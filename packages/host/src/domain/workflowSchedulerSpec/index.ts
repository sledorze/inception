/**
 * Workflow-scheduler spec — public API.
 *
 * Couples `formal/lean/WorkflowScheduler.lean` to the runtime by projecting
 * the Lean transition relation + invariants into executable TS. An
 * integration test harvests `WorkflowRun*` / `WorkflowStep*` events emitted
 * by the production adapter and feeds them through `checkTrace`. Without
 * this coupling the Lean layer is paper safety (AL.5).
 *
 * Internal modules (`state.ts`, `transitions.ts`, `checkTrace.ts`) are
 * private to this directory by dep-cruiser rule; consumers import from
 * this index only.
 */
export type { RunState, StepState, SchedulerState, Violation } from './state.ts'
export { checkTrace, isWorkflowSchedulerEvent } from './checkTrace.ts'
