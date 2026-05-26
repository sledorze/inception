/**
 * Durable workflow adapter (Phase 17.exec.5).
 *
 * Compiles each domain Workflow into an Effect Workflow<N,P,WorkflowRun,Never>,
 * registering one Activity per step. The Effect WorkflowEngine (layerMemory for
 * tests, ClusterWorkflowEngine+SqlMessageStorage for production) handles durability.
 *
 * Lazy registration: workflows are compiled + registered on first run() call.
 * Use Effect.scoped so the registration scope matches the engine's own cleanup
 * strategy (layerMemory ignores the scope; ClusterWorkflowEngine uses it for
 * entity lifecycle). For production, seed the WorkflowStore before building this
 * layer to trigger pre-registration via workflowStore.listAll() at boot.
 */
import { Cause, Clock, DateTime, Effect, Layer, Schema, Scope } from 'effect'
import { Activity, Workflow as EffWf } from 'effect/unstable/workflow'
import { WorkflowEngine } from 'effect/unstable/workflow/WorkflowEngine'
import { runStep } from './helpers/runStep.ts'
import { withStepAwaitingNotification } from './helpers/stepAwaitingNotification.ts'
import { WorkflowJudge } from '../../domain/workflowJudge.ts'
import { WorkflowRun as WorkflowRunSchema, topologicalSort } from '../../domain/workflow.ts'
import type { Workflow as DomainWorkflow, WorkflowRun } from '../../domain/workflow.ts'
import { EventKind } from '../../domain/events.ts'
import { makeCorrelationId, makeSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'

const STEP_AWAITING_THRESHOLD_MS = 30_000
import { EventStore } from '../../ports/driven/EventStore.ts'
import { FitnessLedger } from '../../ports/driven/FitnessLedger.ts'
import { HostStepRegistry } from '../../ports/driven/HostStepRegistry.ts'
import { SandboxExecutor } from '../../ports/driven/SandboxExecutor.ts'
import { WorkflowRunner } from '../../ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../ports/driven/WorkflowStore.ts'

const STORY_REF = 'S17' as const

// ─── Adapter ─────────────────────────────────────────────────────────────────

export const EffectWorkflowRunner = {
  layer: Layer.effect(
    WorkflowRunner,
    Effect.gen(function* () {
      const eventStore = yield* EventStore
      const workflowStore = yield* WorkflowStore
      const sandboxExec = yield* SandboxExecutor
      const hostStepRegistry = yield* HostStepRegistry
      const fitnessLedger = yield* FitnessLedger
      const engine = yield* WorkflowEngine
      // WorkflowJudge is a Context.Reference captured here so Activity fibers —
      // which may not inherit the outer runtime context — get the correct adapter.
      const judge = yield* WorkflowJudge

      type CompiledWf = ReturnType<typeof compileDefinition>
      const wfCache = new Map<string, CompiledWf>()

      const compileDefinition = (def: DomainWorkflow) => {
        const wf = EffWf.make({
          idempotencyKey: (p: { runId: string; correlationId: string }) => p.runId,
          name: def.id,
          payload: { correlationId: Schema.String, runId: Schema.String },
          success: WorkflowRunSchema,
        })
        return wf
      }

      const makeHandler = (def: DomainWorkflow) => (payload: { runId: string; correlationId: string }) =>
        Effect.gen(function* () {
          const correlationId = makeCorrelationId(payload.correlationId)
          const tenantId = yield* CurrentTenantId
          const sessionId = makeSessionId(payload.runId)
          const startNow = DateTime.formatIso(yield* DateTime.now)
          const startMs = yield* Clock.currentTimeMillis

          yield* eventStore
            .append({
              actor: 'host',
              correlationId,
              kind: EventKind.WorkflowRunStarted,
              occurredAt: startNow,
              payload: { runId: payload.runId, version: def.version, workflowId: def.id },
              schemaV: 1,
              sessionId,
              storyRef: STORY_REF,
              tenantId,
            })
            .pipe(Effect.orDie)

          const sorted = topologicalSort(def)

          for (const stepId of sorted) {
            const step = def.steps.find(s => s.id === stepId)!
            const stepStartMs = yield* Clock.currentTimeMillis

            yield* eventStore
              .append({
                actor: 'host',
                correlationId,
                kind: EventKind.WorkflowStepStarted,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: { runId: payload.runId, stepId: step.id, stepType: step.type, workflowId: def.id },
                schemaV: 1,
                sessionId,
                storyRef: STORY_REF,
                tenantId,
              })
              .pipe(Effect.orDie)

            yield* Activity.make({
              // withStepAwaitingNotification emits WorkflowStepAwaitingConnectivity if
              // the step is still in-flight after STEP_AWAITING_THRESHOLD_MS — bridging
              // the local STM block to distributed (Alfred / monitoring) visibility.
              execute: withStepAwaitingNotification(
                { runId: payload.runId, stepId: step.id, workflowId: def.id },
                STEP_AWAITING_THRESHOLD_MS,
                runStep(step, { correlationId, runId: payload.runId, workflowId: def.id }).pipe(
                  Effect.provideService(WorkflowJudge, judge),
                  Effect.provideService(SandboxExecutor, sandboxExec),
                  Effect.provideService(HostStepRegistry, hostStepRegistry),
                  // tapCause covers both typed failures and defects; tapError would
                  // silently skip defects and leave WorkflowStepFailed unemitted.
                  Effect.tapCause(cause =>
                    Cause.hasInterruptsOnly(cause) ?
                      Effect.void
                    : Effect.gen(function* () {
                        const failedAt = DateTime.formatIso(yield* DateTime.now)
                        const failedMs = yield* Clock.currentTimeMillis
                        yield* eventStore
                          .append({
                            actor: 'host',
                            correlationId,
                            kind: EventKind.WorkflowStepFailed,
                            occurredAt: failedAt,
                            payload: {
                              durationMs: failedMs - stepStartMs,
                              error: Cause.pretty(cause),
                              runId: payload.runId,
                              stepId: step.id,
                              workflowId: def.id,
                            },
                            schemaV: 1,
                            sessionId,
                            storyRef: STORY_REF,
                            tenantId,
                          })
                          .pipe(Effect.orDie)
                      }),
                  ),
                  Effect.orDie,
                ),
              ).pipe(Effect.provideService(EventStore, eventStore)),
              name: `${def.id}:${step.id}`,
            })

            const stepEndMs = yield* Clock.currentTimeMillis

            yield* eventStore
              .append({
                actor: 'host',
                correlationId,
                kind: EventKind.WorkflowStepCompleted,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  durationMs: stepEndMs - stepStartMs,
                  runId: payload.runId,
                  stepId: step.id,
                  workflowId: def.id,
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
            id: payload.runId,
            startedAt: startNow,
            status: 'completed' as const,
            version: def.version,
            workflowId: def.id,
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
                runId: payload.runId,
                stepCount: sorted.length,
                workflowId: def.id,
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
              runId: payload.runId,
              version: def.version,
              workflowId: def.id,
            })
            .pipe(Effect.ignore)

          return completedRun
        }).pipe(Effect.provideService(WorkflowEngine, engine))

      // Capture the layer's long-lived scope so registered workflow fibers outlive
      // individual execute() calls. layerMemory does Effect.forkIn(entry.scope) —
      // if the scope closes before execute() runs, fibers get interrupted immediately.
      const layerScope = yield* Effect.scope

      const ensureRegistered = (def: DomainWorkflow): Effect.Effect<CompiledWf> =>
        Effect.gen(function* () {
          const cached = wfCache.get(def.id)
          if (cached !== undefined) {
            return cached
          }
          const wf = compileDefinition(def)
          yield* engine.register(wf, makeHandler(def)).pipe(Effect.provideService(Scope.Scope, layerScope))
          wfCache.set(def.id, wf)
          return wf
        })

      // Pre-register all workflows known at boot time.
      const allWorkflows = yield* workflowStore.listAll().pipe(Effect.orDie)
      for (const def of allWorkflows) {
        yield* ensureRegistered(def)
      }

      return WorkflowRunner.of({
        run: (workflow, runId) =>
          Effect.gen(function* () {
            const correlationId = yield* CurrentCorrelationId
            const tenantId = yield* CurrentTenantId
            const wf = yield* ensureRegistered(workflow)
            const startNow = DateTime.formatIso(yield* DateTime.now)
            const startMs = yield* Clock.currentTimeMillis
            const sessionId = makeSessionId(runId)
            return yield* wf.execute({ correlationId: correlationId as string, runId }).pipe(
              Effect.provideService(WorkflowEngine, engine),
              // Step failures propagate as defects (Effect.orDie in the handler).
              // Catch them here so run() satisfies the WorkflowRunner contract:
              // return WorkflowRun{status:'failed'} rather than failing as Effect.
              // Interruption (engine cancellation, shutdown) re-propagates unchanged.
              Effect.catchCause(cause =>
                Cause.hasInterruptsOnly(cause) ?
                  Effect.failCause(cause)
                : Effect.gen(function* () {
                    const failMs = yield* Clock.currentTimeMillis
                    const failedRun: WorkflowRun = {
                      completedAt: DateTime.formatIso(yield* DateTime.now),
                      id: runId,
                      startedAt: startNow,
                      status: 'failed' as const,
                      version: workflow.version,
                      workflowId: workflow.id,
                    }
                    yield* workflowStore.saveRun(failedRun).pipe(Effect.orDie)
                    // failedStepId is intentionally absent here — the step ID is
                    // already in the preceding WorkflowStepFailed event. Querying
                    // the store from catchCause is fragile; consumers should read
                    // WorkflowStepFailed instead (P1 Option B).
                    yield* eventStore
                      .append({
                        actor: 'host',
                        correlationId,
                        kind: EventKind.WorkflowRunFailed,
                        occurredAt: DateTime.formatIso(yield* DateTime.now),
                        payload: {
                          durationMs: failMs - startMs,
                          error: Cause.pretty(cause),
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
                        fitness: {
                          costPerRun: 0,
                          georgesAcceptanceRate: 0,
                          latencyMs: failMs - startMs,
                          successRate: 0,
                        },
                        occurredAt: DateTime.formatIso(yield* DateTime.now),
                        runId,
                        version: workflow.version,
                        workflowId: workflow.id,
                      })
                      .pipe(Effect.ignore)
                    return failedRun
                  }),
              ),
            )
          }),
      })
    }),
  ),
}
