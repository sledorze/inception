/**
 * Workflow-scheduler spec, projected into executable form (17.4).
 *
 * `formal/lean/WorkflowScheduler.lean` defines the abstract transition
 * relation and proves invariants about it (`stepState_monotone`,
 * `runTerminal_stable`). Those theorems prove the relation is internally
 * consistent; they do NOT prove that `EffectWorkflowRunner` actually
 * refines it. Without a coupling, the Lean layer is paper safety (AL.5).
 *
 * This module is that coupling. It encodes the same transition relation
 * and invariants as the Lean spec, in a form that can be driven from real
 * event traces emitted by the production adapter. An integration test
 * harvests `WorkflowRun*` / `WorkflowStep*` events and feeds them through
 * `checkTrace`; any divergence is a violation.
 *
 * The mapping is one-to-one with the Lean inductive `Trans`:
 *   Lean constructor       ↔ Event kind                ↔ this module
 *   .startRun              ↔ WorkflowRunStarted        ↔ applyRunStarted
 *   .startStep             ↔ WorkflowStepStarted       ↔ applyStepStarted
 *   .completeStep          ↔ WorkflowStepCompleted     ↔ applyStepCompleted
 *   .failStep              ↔ WorkflowStepFailed        ↔ applyStepFailed
 *   .finishCompleted       ↔ WorkflowRunCompleted      ↔ applyRunCompleted
 *   .finishFailed          ↔ WorkflowRunFailed         ↔ applyRunFailed
 *
 * Adding a new transition to the runner without updating both the Lean
 * spec and this module will fail the conformance test.
 */
import { EventKind } from './events.ts'
import type { Workflow } from './workflow.ts'

export type RunState = 'idle' | 'running' | 'completed' | 'failed' | 'cancelled'
export type StepState = 'pending' | 'running' | 'completed' | 'failed'

export type SchedulerState = {
  readonly runState: RunState
  readonly stepState: ReadonlyMap<string, StepState>
}

export type Violation = {
  readonly eventKind: string
  readonly reason: string
  readonly runId: string
  readonly stepId?: string
}

type RelevantPayload = { readonly runId: string; readonly stepId?: string; readonly workflowId: string }
type RelevantEvent = { readonly kind: string; readonly payload: RelevantPayload }

const initialState = (workflow: Workflow): SchedulerState => ({
  runState: 'idle',
  stepState: new Map(workflow.steps.map(s => [s.id, 'pending' as StepState])),
})

const allDepsCompleted = (workflow: Workflow, state: SchedulerState, stepId: string): boolean => {
  const step = workflow.steps.find(s => s.id === stepId)
  if (step === undefined) {
    return false
  }
  return step.dependsOn.every(d => state.stepState.get(d) === 'completed')
}

const allStepsCompleted = (state: SchedulerState): boolean =>
  Array.from(state.stepState.values()).every(s => s === 'completed')

const anyStepFailed = (state: SchedulerState): boolean => Array.from(state.stepState.values()).some(s => s === 'failed')

const setStep = (state: SchedulerState, stepId: string, next: StepState): SchedulerState => {
  const updated = new Map(state.stepState)
  updated.set(stepId, next)
  return { ...state, stepState: updated }
}

const setRun = (state: SchedulerState, next: RunState): SchedulerState => ({ ...state, runState: next })

const violation = (event: RelevantEvent, reason: string, extra?: { stepId?: string }): Violation => ({
  eventKind: event.kind,
  reason,
  runId: event.payload.runId,
  ...(extra?.stepId !== undefined ? { stepId: extra.stepId } : {}),
})

// ─── per-event transitions (mirror of Lean `Trans` constructors) ───────────

const applyRunStarted = (
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  if (state.runState !== 'idle') {
    return { state, violation: violation(event, `StartRun requires runState="idle" but was "${state.runState}"`) }
  }
  return { state: setRun(state, 'running'), violation: null }
}

const applyStepStarted = (
  workflow: Workflow,
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  const stepId = event.payload.stepId
  if (stepId === undefined) {
    return { state, violation: violation(event, 'WorkflowStepStarted payload missing stepId') }
  }
  if (state.runState !== 'running') {
    return {
      state,
      violation: violation(event, `StartStep requires runState="running" but was "${state.runState}"`, { stepId }),
    }
  }
  const current = state.stepState.get(stepId)
  if (current !== 'pending') {
    return {
      state,
      violation: violation(event, `StartStep requires stepState="pending" but was "${String(current)}"`, { stepId }),
    }
  }
  if (!allDepsCompleted(workflow, state, stepId)) {
    return {
      state,
      violation: violation(event, 'StartStep precondition failed: not all dependsOn completed', { stepId }),
    }
  }
  return { state: setStep(state, stepId, 'running'), violation: null }
}

const applyStepCompleted = (
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  const stepId = event.payload.stepId
  if (stepId === undefined) {
    return { state, violation: violation(event, 'WorkflowStepCompleted payload missing stepId') }
  }
  const current = state.stepState.get(stepId)
  if (current !== 'running') {
    return {
      state,
      violation: violation(event, `CompleteStep requires stepState="running" but was "${String(current)}"`, { stepId }),
    }
  }
  return { state: setStep(state, stepId, 'completed'), violation: null }
}

const applyStepFailed = (
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  const stepId = event.payload.stepId
  if (stepId === undefined) {
    return { state, violation: violation(event, 'WorkflowStepFailed payload missing stepId') }
  }
  const current = state.stepState.get(stepId)
  if (current !== 'running') {
    return {
      state,
      violation: violation(event, `FailStep requires stepState="running" but was "${String(current)}"`, { stepId }),
    }
  }
  return { state: setStep(state, stepId, 'failed'), violation: null }
}

const applyRunCompleted = (
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  if (state.runState !== 'running') {
    return {
      state,
      violation: violation(event, `FinishRunCompleted requires runState="running" but was "${state.runState}"`),
    }
  }
  if (!allStepsCompleted(state)) {
    return { state, violation: violation(event, 'FinishRunCompleted requires every step to be completed') }
  }
  return { state: setRun(state, 'completed'), violation: null }
}

const applyRunFailed = (
  state: SchedulerState,
  event: RelevantEvent,
): { state: SchedulerState; violation: Violation | null } => {
  if (state.runState !== 'running') {
    return {
      state,
      violation: violation(event, `FinishRunFailed requires runState="running" but was "${state.runState}"`),
    }
  }
  if (!anyStepFailed(state)) {
    return { state, violation: violation(event, 'FinishRunFailed requires at least one failed step') }
  }
  return { state: setRun(state, 'failed'), violation: null }
}

// ─── trace driver ────────────────────────────────────────────────────────────

const WORKFLOW_EVENT_KINDS: ReadonlySet<string> = new Set([
  EventKind.WorkflowRunStarted,
  EventKind.WorkflowRunCompleted,
  EventKind.WorkflowRunFailed,
  EventKind.WorkflowStepStarted,
  EventKind.WorkflowStepCompleted,
  EventKind.WorkflowStepFailed,
])

export const isWorkflowSchedulerEvent = (kind: string): boolean => WORKFLOW_EVENT_KINDS.has(kind)

/**
 * Drive a sequence of workflow events through the spec's transition relation
 * and return every observed divergence. A conforming trace returns `[]`.
 *
 * Events must be pre-filtered to a single run; the caller is responsible for
 * grouping by runId.
 */
export const checkTrace = (workflow: Workflow, events: readonly RelevantEvent[]): readonly Violation[] => {
  const violations: Violation[] = []
  let state = initialState(workflow)

  for (const event of events) {
    if (!isWorkflowSchedulerEvent(event.kind)) {
      continue
    }
    let result: { state: SchedulerState; violation: Violation | null }
    switch (event.kind) {
      case EventKind.WorkflowRunStarted:
        result = applyRunStarted(state, event)
        break
      case EventKind.WorkflowStepStarted:
        result = applyStepStarted(workflow, state, event)
        break
      case EventKind.WorkflowStepCompleted:
        result = applyStepCompleted(state, event)
        break
      case EventKind.WorkflowStepFailed:
        result = applyStepFailed(state, event)
        break
      case EventKind.WorkflowRunCompleted:
        result = applyRunCompleted(state, event)
        break
      case EventKind.WorkflowRunFailed:
        result = applyRunFailed(state, event)
        break
      default:
        continue
    }
    if (result.violation !== null) {
      violations.push(result.violation)
    }
    state = result.state
  }

  return violations
}
