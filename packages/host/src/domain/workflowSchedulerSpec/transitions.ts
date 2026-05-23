/**
 * Workflow-scheduler spec — transition relation.
 *
 * One TS function per `Trans` constructor in `formal/lean/WorkflowScheduler.lean`.
 * Each function takes the current state + the incoming event and returns either
 * the next state (`ok`) or a violation (`fail`). Pure leaf.
 *
 * Mapping (canonical):
 *   .startRun         ↔ WorkflowRunStarted       ↔ applyRunStarted
 *   .startStep        ↔ WorkflowStepStarted      ↔ applyStepStarted
 *   .completeStep     ↔ WorkflowStepCompleted    ↔ applyStepTerminal('completed')
 *   .failStep         ↔ WorkflowStepFailed       ↔ applyStepTerminal('failed')
 *   .finishCompleted  ↔ WorkflowRunCompleted     ↔ applyRunCompleted
 *   .finishFailed     ↔ WorkflowRunFailed        ↔ applyRunFailed
 */
import type { Workflow } from '../workflow.ts'
import {
  allDepsCompleted,
  allStepsCompleted,
  anyStepFailed,
  setRun,
  setStep,
  type RelevantEvent,
  type SchedulerState,
  type Violation,
} from './state.ts'

export type Result = { state: SchedulerState; violation: Violation | null }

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

export const applyRunStarted = (state: SchedulerState, event: RelevantEvent): Result =>
  state.runState !== 'idle' ?
    fail(state, event, `StartRun requires runState="idle" but was "${state.runState}"`)
  : ok(setRun(state, 'running'))

export const applyStepStarted = (workflow: Workflow, state: SchedulerState, event: RelevantEvent): Result => {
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

export const applyStepTerminal = (
  state: SchedulerState,
  event: RelevantEvent,
  next: 'completed' | 'failed',
): Result => {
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

export const applyRunCompleted = (state: SchedulerState, event: RelevantEvent): Result => {
  if (state.runState !== 'running') {
    return fail(state, event, `FinishRunCompleted requires runState="running" but was "${state.runState}"`)
  }
  if (!allStepsCompleted(state)) {
    return fail(state, event, 'FinishRunCompleted requires every step to be completed')
  }
  return ok(setRun(state, 'completed'))
}

export const applyRunFailed = (state: SchedulerState, event: RelevantEvent): Result => {
  if (state.runState !== 'running') {
    return fail(state, event, `FinishRunFailed requires runState="running" but was "${state.runState}"`)
  }
  if (!anyStepFailed(state)) {
    return fail(state, event, 'FinishRunFailed requires at least one failed step')
  }
  return ok(setRun(state, 'failed'))
}
