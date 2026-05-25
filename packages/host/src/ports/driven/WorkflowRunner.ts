import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { Workflow, WorkflowRun } from '../../domain/workflow.ts'

export const WorkflowRunnerErrorTag = '@app/host/WorkflowRunnerError' as const
export class WorkflowRunnerError extends Schema.TaggedErrorClass<WorkflowRunnerError>()(WorkflowRunnerErrorTag, {
  cause: Schema.Defect,
}) {}

export class WorkflowRunner extends Context.Service<
  WorkflowRunner,
  {
    // Execute a workflow: emit per-step trace events, persist the run, return the completed record.
    // Infrastructure failures propagate as defects (Effect.orDie); step failures are encoded as
    // WorkflowRun{status:'failed'}.  WorkflowRunnerError is reserved for future typed infra errors.
    readonly run: (workflow: Workflow, runId: string) => Effect.Effect<WorkflowRun>
  }
>()('@app/host/ports/driven/WorkflowRunner') {}
