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

type Result = { state: SchedulerState; violation: Violation | null }

const violation = (event: RelevantEvent, reason: string, stepId?: string): Violation => ({
  eventKind: event.kind,
  reason,
  runId: event.payload.runId,
  ...(stepId !== undefined ? { stepId } : {}),
})

const fail = (state: SchedulerState, event: RelevantEvent, reason: string, stepId?: string): Result => ({
  state,
  violation: violation(event, reason, stepId),
})

const ok = (state: SchedulerState): Result => ({ state, violation: null })

// ─── per-event transitions (mirror of Lean `Trans` constructors) ───────────

const applyRunStarted = (state: SchedulerState, event: RelevantEvent): Result =>
  state.runState !== 'idle' ?
    fail(state, event, `StartRun requires runState="idle" but was "${state.runState}"`)
  : ok(setRun(state, 'running'))

const applyStepStarted = (workflow: Workflow, state: SchedulerState, event: RelevantEvent): Result => {
  const stepId = event.payload.stepId
  if (stepId === undefined) {
    return fail(state, event, 'WorkflowStepStarted payload missing stepId')
  }
  if (state.runState !== 'running') {
    return fail(state, event, `StartStep requires runState="running" but was "${state.runState}"`, stepId)
  }
  const current = state.stepState.get(stepId)
  if (current !== 'pending') {
    return fail(state, event, `StartStep requires stepState="pending" but was "${String(current)}"`, stepId)
  }
  if (!allDepsCompleted(workflow, state, stepId)) {
    return fail(state, event, 'StartStep precondition failed: not all dependsOn completed', stepId)
  }
  return ok(setStep(state, stepId, 'running'))
}

const applyStepTerminal = (state: SchedulerState, event: RelevantEvent, next: 'completed' | 'failed'): Result => {
  const action = next === 'completed' ? 'CompleteStep' : 'FailStep'
  const missingMsg = next === 'completed' ? 'WorkflowStepCompleted' : 'WorkflowStepFailed'
  const stepId = event.payload.stepId
  if (stepId === undefined) {
    return fail(state, event, `${missingMsg} payload missing stepId`)
  }
  const current = state.stepState.get(stepId)
  if (current !== 'running') {
    return fail(state, event, `${action} requires stepState="running" but was "${String(current)}"`, stepId)
  }
  return ok(setStep(state, stepId, next))
}

const applyRunCompleted = (state: SchedulerState, event: RelevantEvent): Result => {
  if (state.runState !== 'running') {
    return fail(state, event, `FinishRunCompleted requires runState="running" but was "${state.runState}"`)
  }
  if (!allStepsCompleted(state)) {
    return fail(state, event, 'FinishRunCompleted requires every step to be completed')
  }
  return ok(setRun(state, 'completed'))
}

const applyRunFailed = (state: SchedulerState, event: RelevantEvent): Result => {
  if (state.runState !== 'running') {
    return fail(state, event, `FinishRunFailed requires runState="running" but was "${state.runState}"`)
  }
  if (!anyStepFailed(state)) {
    return fail(state, event, 'FinishRunFailed requires at least one failed step')
  }
  return ok(setRun(state, 'failed'))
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
        result = applyStepTerminal(state, event, 'completed')
        break
      case EventKind.WorkflowStepFailed:
        result = applyStepTerminal(state, event, 'failed')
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
