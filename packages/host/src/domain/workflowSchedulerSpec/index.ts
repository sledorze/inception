/**
 * Workflow-scheduler spec — public API.
 *
 * Couples `formal/lean/WorkflowScheduler.lean` to the runtime by projecting
 * the Lean transition relation + invariants into executable TS. An
 * integration test harvests `WorkflowRun*` / `WorkflowStep*` events emitted
 * by the production adapter and feeds them through `checkTrace`. Without
 * this coupling the Lean layer is paper safety (AL.5).
 *
 * Lean ↔ TS constructor mapping (canonical; see `transitions.ts` for the
 * apply functions):
 *   .startRun         ↔ WorkflowRunStarted       ↔ applyRunStarted
 *   .startStep        ↔ WorkflowStepStarted      ↔ applyStepStarted
 *   .completeStep     ↔ WorkflowStepCompleted    ↔ applyStepTerminal('completed')
 *   .failStep         ↔ WorkflowStepFailed       ↔ applyStepTerminal('failed')
 *   .finishCompleted  ↔ WorkflowRunCompleted     ↔ applyRunCompleted
 *   .finishFailed     ↔ WorkflowRunFailed        ↔ applyRunFailed
 *   .cancel           ↔ WorkflowRunCancelled     ↔ applyRunCancelled
 *
 * Internal modules (`state.ts`, `transitions.ts`, `checkTrace.ts`) are
 * private to this directory by dep-cruiser rule
 * `workflow-scheduler-spec-internals-private`; consumers import from this
 * index only. (Note: dep-cruise only scans `packages/host/src/`, so the
 * rule enforces the boundary against other `src/` modules; the `tests/`
 * convention is documented and audited at review time.)
 */
export type { RelevantEvent, RelevantPayload, RunState, StepState, SchedulerState, Violation } from './state.ts'
export { checkTrace, isWorkflowSchedulerEvent } from './checkTrace.ts'
