import type { Effect, Option } from 'effect'
import { Context, Schema } from 'effect'
import type { FitnessVector, Workflow, WorkflowRun, WorkflowVersion } from '../../domain/workflow.ts'

export const WorkflowStoreErrorTag = '@app/host/WorkflowStoreError' as const
export class WorkflowStoreError extends Schema.TaggedErrorClass<WorkflowStoreError>()(WorkflowStoreErrorTag, {
  cause: Schema.Defect,
}) {}

export class WorkflowValidationError extends Schema.TaggedErrorClass<WorkflowValidationError>()(
  '@app/host/WorkflowValidationError',
  { reason: Schema.String },
) {}

export class WorkflowStore extends Context.Service<
  WorkflowStore,
  {
    // Validate + persist a workflow definition. Bumps version and archives the previous.
    readonly save: (workflow: Workflow) => Effect.Effect<WorkflowVersion, WorkflowStoreError | WorkflowValidationError>
    // Retrieve the current (latest) version of a workflow by id.
    readonly get: (id: string) => Effect.Effect<Option.Option<Workflow>, WorkflowStoreError>
    // List all workflows (current versions only).
    readonly listAll: () => Effect.Effect<readonly Workflow[], WorkflowStoreError>
    // Retrieve a specific archived version.
    readonly getVersion: (
      id: string,
      version: number,
    ) => Effect.Effect<Option.Option<WorkflowVersion>, WorkflowStoreError>
    // Persist an execution record.
    readonly saveRun: (run: WorkflowRun) => Effect.Effect<WorkflowRun, WorkflowStoreError>
    // List all runs for a workflow.
    readonly listRuns: (workflowId: string) => Effect.Effect<readonly WorkflowRun[], WorkflowStoreError>
    // Record fitness metrics against a completed run.
    readonly recordFitness: (runId: string, fitness: FitnessVector) => Effect.Effect<void, WorkflowStoreError>
  }
>()('@app/host/ports/driven/WorkflowStore') {}
