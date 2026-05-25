/**
 * Workflow-scheduler spec — state shape + pure algebra.
 *
 * Mirror of the Lean `SchedulerState` structure in
 * `formal/lean/WorkflowScheduler.lean`. Pure leaf: depends only on the
 * parent `domain/` tree; no application / adapter / port / runtime imports.
 */
import type { Workflow } from '../workflow.ts'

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

export type RelevantPayload = { readonly runId: string; readonly stepId?: string; readonly workflowId: string }
export type RelevantEvent = { readonly kind: string; readonly payload: RelevantPayload }

export const initialState = (workflow: Workflow): SchedulerState => ({
  runState: 'idle',
  stepState: new Map(workflow.steps.map(s => [s.id, 'pending' as StepState])),
})

export const allDepsCompleted = (workflow: Workflow, state: SchedulerState, stepId: string): boolean => {
  const step = workflow.steps.find(s => s.id === stepId)
  if (step === undefined) {
    return false
  }
  return step.dependsOn.every(d => state.stepState.get(d) === 'completed')
}

export const allStepsCompleted = (state: SchedulerState): boolean =>
  Array.from(state.stepState.values()).every(s => s === 'completed')

export const anyStepFailed = (state: SchedulerState): boolean =>
  Array.from(state.stepState.values()).some(s => s === 'failed')

export const noStepRunning = (state: SchedulerState): boolean =>
  !Array.from(state.stepState.values()).some(s => s === 'running')

export const setStep = (state: SchedulerState, stepId: string, next: StepState): SchedulerState => {
  const updated = new Map(state.stepState)
  updated.set(stepId, next)
  return { ...state, stepState: updated }
}

export const setRun = (state: SchedulerState, next: RunState): SchedulerState => ({ ...state, runState: next })
