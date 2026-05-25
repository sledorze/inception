/**
 * L5 Promotion workflow — end-to-end execution (TODO 17.5).
 *
 * Drives the seed L5 workflow through `InMemoryWorkflowRunner` against a
 * fixture `PromotionMetrics` and asserts the AUTO step dispatches
 * through the `HostStepRegistry`:
 *
 *  - Healthy backlog (oldest 5 d, 3 proposed)          → AUTO passes.
 *  - Stale backlog (oldest 45 d > STALE_REVIEW_DAYS=30) → AUTO fails.
 *  - No proposals yet                                   → AUTO no-ops
 *    (hybrid-low — Phase 4 active but cold).
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryPromotionMetrics } from '../../src/adapters/driven/InMemoryPromotionMetrics.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L5_PROMOTION_KEY, l5PromotionAutoStep } from '../../src/application/l5PromotionAutoStep.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { makeL5PromotionWorkflow } from '../../src/domain/l5PromotionWorkflow.ts'
import type { PromotionMetricsSnapshot } from '../../src/domain/promotion/index.ts'
import { CurrentCorrelationId } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { PromotionMetrics } from '../../src/ports/driven/PromotionMetrics.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'

const emptyPerActor = [
  { activeWorkingMethodEdits: 0, actor: 'georges' as const, approved24h: 0, proposed24h: 0 },
  { activeWorkingMethodEdits: 0, actor: 'alfred' as const, approved24h: 0, proposed24h: 0 },
  { activeWorkingMethodEdits: 0, actor: 'claude' as const, approved24h: 0, proposed24h: 0 },
]

const makeLayer = (snapshot: PromotionMetricsSnapshot) => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL5PromotionWorkflow()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const metricsLayer = InMemoryPromotionMetrics.layer(snapshot)
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const metrics = yield* PromotionMetrics
      return InMemoryHostStepRegistry.layer({
        [L5_PROMOTION_KEY]: l5PromotionAutoStep.pipe(Effect.provideService(PromotionMetrics, metrics)),
      })
    }),
  ).pipe(Layer.provide(metricsLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, metricsLayer)
}

describe('L5 Promotion workflow — end-to-end via host-step registry', () => {
  it.effect('healthy backlog (5 d, 3 proposed) → AUTO succeeds', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL5PromotionWorkflow(), 'l5-run-healthy')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowRunStarted)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(
      Effect.provide(
        makeLayer({
          oldestUnresolvedAgeDays: 5,
          perActor: emptyPerActor,
          promoted: 1,
          proposed: 3,
          rejected: 0,
        }),
      ),
    ),
  )

  it.effect('stale backlog (45 d) → AUTO fails (guard fires)', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const run = yield* runner
        .run(makeL5PromotionWorkflow(), 'l5-run-stale')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      // Runner now returns a failed WorkflowRun instead of dying.
      expect(run.status).toBe('failed')
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepFailed)
      expect(kinds).toContain(EventKind.WorkflowRunFailed)
    }).pipe(
      Effect.provide(
        makeLayer({
          oldestUnresolvedAgeDays: 45,
          perActor: emptyPerActor,
          promoted: 0,
          proposed: 2,
          rejected: 0,
        }),
      ),
    ),
  )

  it.effect('no proposals yet → AUTO no-ops, workflow proceeds', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL5PromotionWorkflow(), 'l5-run-empty')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(
      Effect.provide(
        makeLayer({
          oldestUnresolvedAgeDays: 0,
          perActor: emptyPerActor,
          promoted: 0,
          proposed: 0,
          rejected: 0,
        }),
      ),
    ),
  )
})
