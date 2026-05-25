/**
 * Integration test for the workflow admin routes (17.exec.8).
 *
 * Tests the application layer behaviour driven by the two routes:
 *   GET  /api/admin/workflows     — WorkflowStore.listAll()
 *   POST /api/admin/workflows/:id/run — emit WorkflowRunRequested + run workflow
 *
 * Tests at the service layer (not via HTTP) to avoid spinning up a real server.
 * The route logic is thin glue (param extraction + jsonOk/jsonErr); what matters
 * is the observable outcome: events in EventStore + completed WorkflowRun.
 */
import { Effect, Layer, Option } from 'effect'
import { WorkflowEngine } from 'effect/unstable/workflow'
import { expect, layer } from '@effect/vitest'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L1_OPEN_COUNT_KEY } from '../../src/application/l1OpenCountAutoStep.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeL1FrictionFixWorkflow } from '../../src/domain/l1FrictionFixWorkflow.ts'
import { makeL4SupervisorMonitorWorkflow } from '../../src/domain/l4SupervisorMonitorWorkflow.ts'
import { makeL6SessionContextWorkflow } from '../../src/domain/l6SessionContextWorkflow.ts'
import { makeL7BreakdownStrategyWorkflow } from '../../src/domain/l7BreakdownStrategyWorkflow.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

const SEED = [
  makeL1FrictionFixWorkflow(),
  makeL4SupervisorMonitorWorkflow(),
  makeL6SessionContextWorkflow(),
  makeL7BreakdownStrategyWorkflow(),
]

const testLayer = (() => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed(SEED)
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(workflowStoreLayer),
    Layer.provide(eventStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({ [L1_OPEN_COUNT_KEY]: Effect.void })),
    Layer.provide(WorkflowEngine.layerMemory),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer)
})()

layer(testLayer)('workflowsAdminRoute — GET /api/admin/workflows', it => {
  it.effect('WorkflowStore is seeded with l1-friction-fix at boot', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const all = yield* store.listAll()
      expect(all.length).toBeGreaterThanOrEqual(1)
      expect(all.some(w => w.id === 'l1-friction-fix')).toBe(true)
    }),
  )

  it.effect('store.get returns Some for a known workflow id', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const found = yield* store.get('l1-friction-fix')
      expect(Option.isSome(found)).toBe(true)
      expect(Option.getOrThrow(found).name).toBe('L1 — Friction → Fix')
    }),
  )

  it.effect('store.get returns None for an unknown workflow id', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const found = yield* store.get('does-not-exist')
      expect(Option.isNone(found)).toBe(true)
    }),
  )
})

layer(testLayer)('workflowsAdminRoute — POST /api/admin/workflows/:id/run', it => {
  it.effect('runner.run returns a completed WorkflowRun', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const runner = yield* WorkflowRunner
      const wf = Option.getOrThrow(yield* store.get('l1-friction-fix'))
      const result = yield* runner.run(wf, 'run-route-001')
      expect(result.status).toBe('completed')
      expect(result.workflowId).toBe('l1-friction-fix')
    }),
  )

  it.effect('run emits WorkflowRunRequested pattern (WorkflowRunStarted present)', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const runner = yield* WorkflowRunner
      const eventStore = yield* EventStore
      const wf = Option.getOrThrow(yield* store.get('l1-friction-fix'))
      yield* runner.run(wf, 'run-route-002')
      const events = yield* eventStore.query({})
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowRunStarted)
      expect(kinds).toContain(EventKind.WorkflowRunCompleted)
    }),
  )

  it.effect('run persists WorkflowRun in WorkflowStore', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const runner = yield* WorkflowRunner
      const wf = Option.getOrThrow(yield* store.get('l1-friction-fix'))
      yield* runner.run(wf, 'run-route-003')
      const runs = yield* store.listRuns('l1-friction-fix')
      expect(runs.some(r => r.id === 'run-route-003' && r.status === 'completed')).toBe(true)
    }),
  )
})
