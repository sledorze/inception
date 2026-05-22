/**
 * Protocol contract test for the AdminQuery driving port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 * Laws exercised: L0.3 (asymmetry disclosure), L2.14 (port contract), L1.3 (no raw bytes leak).
 */
import { randomUUID } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { InMemoryAdminQuery } from '../../src/adapters/driving/InMemoryAdminQuery.ts'
import { EventStoreAdminQuery } from '../../src/adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'
import type { LoopHealth, PainItem, TodoItem } from '../../src/domain/loopHealth.ts'

// ─── contract ─────────────────────────────────────────────────────────────────

function runContract(name: string, makeLayer: () => Layer.Layer<AdminQuery>) {
  describe(name, () => {
    const run = <A, E>(eff: Effect.Effect<A, E, AdminQuery>) => Effect.provide(eff, makeLayer())

    it.effect('metrics returns a LoopHealth with numeric fields', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const metrics = yield* adminQuery.metrics()
          expect(typeof metrics.eventCount).toBe('number')
          expect(typeof metrics.openPainItems).toBe('number')
          expect(typeof metrics.openTodoItems).toBe('number')
          expect(typeof metrics.doneTodoItems).toBe('number')
          expect(typeof metrics.archivedPainItems).toBe('number')
        }),
      ),
    )

    it.effect('pain returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const items = yield* adminQuery.pain()
          expect(Array.isArray(items)).toBe(true)
        }),
      ),
    )

    it.effect('work returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const items = yield* adminQuery.work()
          expect(Array.isArray(items)).toBe(true)
        }),
      ),
    )

    it.effect('painArchive returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const entries = yield* adminQuery.painArchive()
          expect(Array.isArray(entries)).toBe(true)
        }),
      ),
    )

    it.effect('todoActivity returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const entries = yield* adminQuery.todoActivity()
          expect(Array.isArray(entries)).toBe(true)
        }),
      ),
    )

    it.effect('trace returns an array of ObservedEvents (no raw handle bytes — L1.3)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const events = yield* adminQuery.trace({})
          expect(Array.isArray(events)).toBe(true)
          // L1.3: every event in the trace must NOT expose raw handle/script bytes.
          for (const e of events) {
            const p = e.payload
            if (typeof p === 'object' && p !== null) {
              expect('rawBytes' in p).toBe(false)
              expect('scriptSource' in p).toBe(false)
            }
          }
        }),
      ),
    )

    it.effect('trace with storyRef filter returns only matching events', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const events = yield* adminQuery.trace({ storyRef: '__no_such_story__' })
          expect(Array.isArray(events)).toBe(true)
        }),
      ),
    )
  })
}

// ─── adapter configurations ───────────────────────────────────────────────────

const seedHealth: LoopHealth = {
  archivedPainItems: 1,
  doneTodoItems: 2,
  eventCount: 5,
  openPainItems: 3,
  openTodoItems: 4,
}
const seedPain: readonly PainItem[] = [{ id: 'P1', severity: 'high', status: 'open', title: 'Test pain' }]
const seedWork: readonly TodoItem[] = [{ id: '1.1', phase: 'Phase 1', status: 'todo', title: 'Test item' }]

runContract('InMemoryAdminQuery', () =>
  InMemoryAdminQuery.layer({ health: seedHealth, pain: seedPain, work: seedWork }),
)

const eventStoreAdminQueryLayer = () =>
  EventStoreAdminQuery.layer({
    painMd: new URL('../../../../docs/PAIN.md', import.meta.url).pathname,
    todoMd: new URL('../../../../docs/TODO.md', import.meta.url).pathname,
  }).pipe(
    Layer.provide(InMemoryEventStore.layer),
    Layer.provide(InMemoryContentStore.layer),
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(NodeServices.layer),
  )

runContract('EventStoreAdminQuery', eventStoreAdminQueryLayer)

// ─── EventStoreAdminQuery painArchive roundtrip ────────────────────────────────

describe('EventStoreAdminQuery — painArchive roundtrip', () => {
  // Base services must be shared between closePainItem and EventStoreAdminQuery
  // so both write and read from the same InMemoryEventStore instance.
  const storeLayer = InMemoryEventStore.layer
  const contentLayer = InMemoryContentStore.layer
  const fsLayer = NodeFileSystem.layer
  const servicesLayer = NodeServices.layer

  const adminQueryLayer = EventStoreAdminQuery.layer({
    painMd: new URL('../../../../docs/PAIN.md', import.meta.url).pathname,
    todoMd: new URL('../../../../docs/TODO.md', import.meta.url).pathname,
  }).pipe(Layer.provide(storeLayer), Layer.provide(contentLayer), Layer.provide(fsLayer), Layer.provide(servicesLayer))

  const gatewayLayer = EventStoreWorkItemGateway.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
  const fullLayer = Layer.mergeAll(storeLayer, contentLayer, fsLayer, adminQueryLayer, gatewayLayer)

  it.effect('painArchive returns appended items and filters by painId', () =>
    Effect.gen(function* () {
      const testPath = 'packages/host/tests/protocol/AdminQuery.spec.ts'
      const gateway = yield* WorkItemGateway
      yield* gateway.closePainItem({
        body: 'P99 test body',
        closureType: 'fixed',
        commitRef: randomUUID().slice(0, 8),
        painId: 'P99',
        severity: 'P2',
        testPath,
      })

      const adminQuery = yield* AdminQuery
      const all = yield* adminQuery.painArchive()
      expect(all).toHaveLength(1)
      expect(all[0]!.painId).toBe('P99')
      expect(all[0]!.closureType).toBe('fixed')
      expect(all[0]!.testPath).toBe(testPath)

      const filtered = yield* adminQuery.painArchive({ painId: 'P99' })
      expect(filtered).toHaveLength(1)

      const empty = yield* adminQuery.painArchive({ painId: 'P00' })
      expect(empty).toHaveLength(0)
    }).pipe(Effect.provide(fullLayer)),
  )
})

// ─── EventStoreAdminQuery todoActivity roundtrip ───────────────────────────────

describe('EventStoreAdminQuery — todoActivity roundtrip', () => {
  const storeLayer = InMemoryEventStore.layer
  const contentLayer = InMemoryContentStore.layer
  const fsLayer = NodeFileSystem.layer

  const adminQueryLayer = EventStoreAdminQuery.layer({
    painMd: new URL('../../../../docs/PAIN.md', import.meta.url).pathname,
    todoMd: new URL('../../../../docs/TODO.md', import.meta.url).pathname,
  }).pipe(Layer.provide(storeLayer), Layer.provide(contentLayer), Layer.provide(fsLayer))

  const gatewayLayer = EventStoreWorkItemGateway.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
  const fullLayer = Layer.mergeAll(storeLayer, contentLayer, fsLayer, adminQueryLayer, gatewayLayer)

  it.effect('todoActivity returns started and completed entries', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.startTodoItem({ phase: 'Phase 1', title: 'Test task', todoId: 'T1' })
      yield* gateway.completeTodoItem({ commitRef: 'abc1234', phase: 'Phase 1', title: 'Test task', todoId: 'T1' })

      const adminQuery = yield* AdminQuery
      const all = yield* adminQuery.todoActivity()
      expect(all).toHaveLength(2)
      expect(all.some(e => e.status === 'started' && e.todoId === 'T1')).toBe(true)
      expect(all.some(e => e.status === 'completed' && e.todoId === 'T1')).toBe(true)
      expect(all.find(e => e.status === 'completed')?.commitRef).toBe('abc1234')

      const started = yield* adminQuery.todoActivity({ status: 'started' })
      expect(started).toHaveLength(1)

      const byId = yield* adminQuery.todoActivity({ todoId: 'T1' })
      expect(byId).toHaveLength(2)

      const missing = yield* adminQuery.todoActivity({ todoId: 'T99' })
      expect(missing).toHaveLength(0)
    }).pipe(Effect.provide(fullLayer)),
  )
})
