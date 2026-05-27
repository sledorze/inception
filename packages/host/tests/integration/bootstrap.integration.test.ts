/**
 * Smoke test for runtime/bind.ts — the as-shipped composition root.
 *
 * The pairing matrix covers Laws and Ports but not bind.ts, which silently
 * swapped from InMemoryEventStore to SqliteEventStore in 3.3. This is the
 * first test consumer of appLayer; it proves the as-shipped wiring actually
 * constructs without error.
 *
 * Uses @effect/vitest layer() helper so all assertions stay inside it.effect,
 * consistent with the Effect-test-pattern (check-effect-patterns.sh rule 3).
 * DB_PATH is evaluated at bind.ts module-import time — this test uses the
 * default data/events.db and only reads, never writes.
 */
import { Effect } from 'effect'
import { expect, layer } from '@effect/vitest'
import { GeorgesToolkit } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { makeL2CycleHuntWorkflow } from '../../src/runtime/workflows/l2CycleHuntWorkflow.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { SandboxExecutor } from '../../src/ports/driven/SandboxExecutor.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'
import { testAppLayer } from '../../src/runtime/bind.ts'

// testAppLayer uses WorkflowEngine.layerMemory instead of ClusterWorkflowEngine so that
// @effect/vitest's afterAll scope-close completes without hanging on sharding daemon fibers.
layer(testAppLayer)('bootstrap — appLayer composition root (bind.ts)', it => {
  it.effect('resolves EventStore and accepts a query without throwing', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const events = yield* store.query({ limit: 1 })
      expect(Array.isArray(events)).toBe(true)
    }),
  )

  it.effect('resolves GeorgesToolkit — full service graph builds', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      expect(toolkit).toBeDefined()
      expect(typeof toolkit.handle).toBe('function')
    }),
  )

  it.effect('toolkit can list-tools (WorkspaceMount + ToolRegistry + PolicyGate wired)', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const stream = yield* toolkit.handle('list-tools', { role: 'Architect' })
      expect(stream).toBeDefined()
    }),
  )

  it.effect('resolves AdminQuery — metrics + trace available', () =>
    Effect.gen(function* () {
      const adminQuery = yield* AdminQuery
      const metrics = yield* adminQuery.metrics()
      expect(typeof metrics.eventCount).toBe('number')
      expect(typeof metrics.openPainItems).toBe('number')
      expect(typeof metrics.openTodoItems).toBe('number')
    }),
  )

  it.effect('resolves SandboxExecutor — OsProcessSandboxExecutor wired', () =>
    Effect.gen(function* () {
      const sandbox = yield* SandboxExecutor
      expect(sandbox).toBeDefined()
      expect(typeof sandbox.run).toBe('function')
    }),
  )

  it.effect('resolves WorkflowStore with seed workflow l1-friction-fix', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const all = yield* store.listAll()
      expect(all.some(w => w.id === 'l1-friction-fix')).toBe(true)
    }),
  )

  it.effect('resolves WorkflowStore with seed workflow l2-cycle-hunt (17.5 spike)', () =>
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const all = yield* store.listAll()
      const l2 = all.find(w => w.id === 'l2-cycle-hunt')
      expect(l2).toBeDefined()
      // Spec the L2 step shape: AUTO recency → HYBRID quality → JUDGEMENT impact.
      const expected = makeL2CycleHuntWorkflow()
      expect(l2?.steps.map(s => s.id)).toEqual(expected.steps.map(s => s.id))
      expect(l2?.steps.map(s => s.type)).toEqual(['AUTO', 'HYBRID', 'JUDGEMENT'])
    }),
  )

  it.effect('resolves WorkflowRunner — EffectWorkflowRunner wired', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      expect(runner).toBeDefined()
      expect(typeof runner.run).toBe('function')
    }),
  )
})
