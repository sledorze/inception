import { Cause, Clock, DateTime, Effect, Layer } from 'effect'
import { EventKind } from '../../domain/events.ts'
import { topologicalSort } from '../../domain/workflow.ts'
import type { Workflow, WorkflowRun } from '../../domain/workflow.ts'
import { makeSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { runStep } from './helpers/runStep.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { FitnessLedger } from '../../ports/driven/FitnessLedger.ts'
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
      const fitnessLedger = yield* FitnessLedger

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

              const stepError = yield* runStep(step, { correlationId, runId, workflowId: workflow.id }).pipe(
                Effect.provideService(SandboxExecutor, sandboxExec),
                Effect.provideService(EventStore, eventStore),
                Effect.provideService(HostStepRegistry, hostStepRegistry),
                Effect.matchCause({
                  onFailure: cause => Cause.pretty(cause),
                  onSuccess: () => null as string | null,
                }),
              )
              const stepEndMs = yield* Clock.currentTimeMillis

              if (stepError !== null) {
                yield* eventStore
                  .append({
                    actor: 'host',
                    correlationId,
                    kind: EventKind.WorkflowStepFailed,
                    occurredAt: DateTime.formatIso(yield* DateTime.now),
                    payload: {
                      durationMs: stepEndMs - stepStartMs,
                      error: stepError,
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
                const runEndMs = yield* Clock.currentTimeMillis
                const failedRun: WorkflowRun = {
                  completedAt: DateTime.formatIso(yield* DateTime.now),
                  id: runId,
                  startedAt: startNow,
                  status: 'failed' as const,
                  version: workflow.version,
                  workflowId: workflow.id,
                }
                yield* workflowStore.saveRun(failedRun).pipe(Effect.orDie)
                yield* eventStore
                  .append({
                    actor: 'host',
                    correlationId,
                    kind: EventKind.WorkflowRunFailed,
                    occurredAt: DateTime.formatIso(yield* DateTime.now),
                    payload: {
                      durationMs: runEndMs - startMs,
                      error: stepError,
                      failedStepId: step.id,
                      runId,
                      workflowId: workflow.id,
                    },
                    schemaV: 1,
                    sessionId,
                    storyRef: STORY_REF,
                    tenantId,
                  })
                  .pipe(Effect.orDie)
                yield* fitnessLedger
                  .record({
                    fitness: { costPerRun: 0, georgesAcceptanceRate: 0, latencyMs: runEndMs - startMs, successRate: 0 },
                    occurredAt: DateTime.formatIso(yield* DateTime.now),
                    runId,
                    version: workflow.version,
                    workflowId: workflow.id,
                  })
                  .pipe(Effect.ignore)
                return failedRun
              }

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

            yield* fitnessLedger
              .record({
                fitness: { costPerRun: 0, georgesAcceptanceRate: 0, latencyMs: endMs - startMs, successRate: 1 },
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                runId,
                version: workflow.version,
                workflowId: workflow.id,
              })
              .pipe(Effect.ignore)

            return completedRun
          }),
      })
    }),
  ),
}
