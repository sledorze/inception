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
    readonly run: (workflow: Workflow, runId: string) => Effect.Effect<WorkflowRun, WorkflowRunnerError>
  }
>()('@app/host/ports/driven/WorkflowRunner') {}
