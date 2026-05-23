import { Clock, DateTime, Effect, Layer } from 'effect'
import { EventKind } from '../../domain/events.ts'
import { topologicalSort } from '../../domain/workflow.ts'
import type { Workflow, WorkflowRun } from '../../domain/workflow.ts'
import { makeSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { runStep } from './helpers/runStep.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { HostStepRegistry } from '../../ports/driven/HostStepRegistry.ts'
import { SandboxExecutor } from '../../ports/driven/SandboxExecutor.ts'
import { WorkflowStore } from '../../ports/driven/WorkflowStore.ts'
import { WorkflowRunner } from '../../ports/driven/WorkflowRunner.ts'

const STORY_REF = 'S17'

export const InMemoryWorkflowRunner = {
  layer: Layer.effect(
    WorkflowRunner,
    Effect.gen(function* () {
      const eventStore = yield* EventStore
      const workflowStore = yield* WorkflowStore
      const sandboxExec = yield* SandboxExecutor
      const hostStepRegistry = yield* HostStepRegistry

      return WorkflowRunner.of({
        run: (workflow: Workflow, runId: string) =>
          Effect.gen(function* () {
            const tenantId = yield* CurrentTenantId
            const correlationId = yield* CurrentCorrelationId
            const sessionId = makeSessionId(runId)
            const startNow = DateTime.formatIso(yield* DateTime.now)
            const startMs = yield* Clock.currentTimeMillis

            yield* eventStore
              .append({
                actor: 'host',
                correlationId,
                kind: EventKind.WorkflowRunStarted,
                occurredAt: startNow,
                payload: { runId, version: workflow.version, workflowId: workflow.id },
                schemaV: 1,
                sessionId,
                storyRef: STORY_REF,
                tenantId,
              })
              .pipe(Effect.orDie)

            const sorted = topologicalSort(workflow)

            for (const stepId of sorted) {
              const step = workflow.steps.find(s => s.id === stepId)!
              const stepStartMs = yield* Clock.currentTimeMillis

              yield* eventStore
                .append({
                  actor: 'host',
                  correlationId,
                  kind: EventKind.WorkflowStepStarted,
                  occurredAt: DateTime.formatIso(yield* DateTime.now),
                  payload: { runId, stepId: step.id, stepType: step.type, workflowId: workflow.id },
                  schemaV: 1,
                  sessionId,
                  storyRef: STORY_REF,
                  tenantId,
                })
                .pipe(Effect.orDie)

              yield* runStep(step, { correlationId, runId, workflowId: workflow.id }).pipe(
                Effect.provideService(SandboxExecutor, sandboxExec),
                Effect.provideService(EventStore, eventStore),
                Effect.provideService(HostStepRegistry, hostStepRegistry),
                Effect.orDie,
              )

              const stepEndMs = yield* Clock.currentTimeMillis
              yield* eventStore
                .append({
                  actor: 'host',
                  correlationId,
                  kind: EventKind.WorkflowStepCompleted,
                  occurredAt: DateTime.formatIso(yield* DateTime.now),
                  payload: {
                    durationMs: stepEndMs - stepStartMs,
                    runId,
                    stepId: step.id,
                    workflowId: workflow.id,
                  },
                  schemaV: 1,
                  sessionId,
                  storyRef: STORY_REF,
                  tenantId,
                })
                .pipe(Effect.orDie)
            }

            const endMs = yield* Clock.currentTimeMillis
            const completedRun: WorkflowRun = {
              completedAt: DateTime.formatIso(yield* DateTime.now),
              id: runId,
              startedAt: startNow,
              status: 'completed' as const,
              version: workflow.version,
              workflowId: workflow.id,
            }

            yield* workflowStore.saveRun(completedRun).pipe(Effect.orDie)

            yield* eventStore
              .append({
                actor: 'host',
                correlationId,
                kind: EventKind.WorkflowRunCompleted,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  durationMs: endMs - startMs,
                  runId,
                  stepCount: sorted.length,
                  workflowId: workflow.id,
                },
                schemaV: 1,
                sessionId,
                storyRef: STORY_REF,
                tenantId,
              })
              .pipe(Effect.orDie)

            return completedRun
          }),
      })
    }),
  ),
}
