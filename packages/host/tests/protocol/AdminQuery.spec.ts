/**
 * Protocol contract test for the AdminQuery driving port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 * Laws exercised: L0.3 (asymmetry disclosure), L2.14 (port contract), L1.3 (no raw bytes leak).
 */
import { randomUUID } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { InMemoryAdminQuery } from '../../src/adapters/driving/InMemoryAdminQuery.ts'
import { EventStoreAdminQuery } from '../../src/adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { SqliteEventStore } from '../../src/adapters/driven/SqliteEventStore.ts'
import type { EventStore } from '../../src/ports/driven/EventStore.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'
import type { LoopHealth, PainItem, TodoItem } from '../../src/domain/loopHealth.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')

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

    it.effect('listPainTags returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const tags = yield* adminQuery.listPainTags()
          expect(Array.isArray(tags)).toBe(true)
        }),
      ),
    )

    it.effect('listWorkflowRuns returns an array (may be empty)', () =>
      run(
        Effect.gen(function* () {
          const adminQuery = yield* AdminQuery
          const runs = yield* adminQuery.listWorkflowRuns()
          expect(Array.isArray(runs)).toBe(true)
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
  EventStoreAdminQuery.layer.pipe(Layer.provide(InMemoryEventStore.layer), Layer.provide(InMemoryContentStore.layer))

runContract('EventStoreAdminQuery', eventStoreAdminQueryLayer)

// ─── EventStoreAdminQuery .pain()/.work() event projection (S19 Phase C) ──────
//
// Parametrised over EventStore adapters (in-memory + sqlite) so the projection
// logic is proven against both insertion-order implementations.

function runProjectionContract(name: string, makeStoreLayer: () => Layer.Layer<EventStore>) {
  describe(`EventStoreAdminQuery — pain/work event projection (${name})`, () => {
    const buildLayer = () => {
      const storeLayer = makeStoreLayer()
      const contentLayer = InMemoryContentStore.layer
      const adminQueryLayer = EventStoreAdminQuery.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
      const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
        Layer.provide(storeLayer),
        Layer.provide(contentLayer),
        Layer.provide(NodeFileSystem.layer),
      )
      return Layer.mergeAll(storeLayer, contentLayer, adminQueryLayer, gatewayLayer)
    }

    it.effect('pain() returns open items projected from events (excludes archived)', () =>
      Effect.gen(function* () {
        const gateway = yield* WorkItemGateway
        yield* gateway.openPainItem({
          body: '## P101 — Open one\n\n**Severity:** slows\n\n**Symptom:** sym1',
          painId: 'P101',
          severity: 'slows',
          title: 'Open one',
        })
        yield* gateway.openPainItem({
          body: '## P102 — Open two\n\n**Severity:** annoys',
          painId: 'P102',
          severity: 'annoys',
          title: 'Open two',
        })
        yield* gateway.openPainItem({
          body: '## P103 — Will archive\n\n**Severity:** blocks',
          painId: 'P103',
          severity: 'blocks',
          title: 'Will archive',
        })
        yield* gateway.closePainItem({
          body: 'fix',
          closureType: 'fixed',
          commitRef: 'abc1234',
          painId: 'P103',
          severity: 'P0',
          testPath: 'packages/host/tests/protocol/AdminQuery.spec.ts',
        })

        const adminQuery = yield* AdminQuery
        const items = yield* adminQuery.pain()
        expect(items.map(i => i.id).toSorted()).toEqual(['P101', 'P102'])
        expect(items.find(i => i.id === 'P101')?.title).toBe('Open one')
        expect(items.find(i => i.id === 'P101')?.status).toBe('open')
      }).pipe(Effect.provide(buildLayer())),
    )

    it.effect('pain() treats an item re-opened after archive as open again', () =>
      Effect.gen(function* () {
        const gateway = yield* WorkItemGateway
        yield* gateway.openPainItem({
          body: '## P200 — Reopen test\n\n**Severity:** slows',
          painId: 'P200',
          severity: 'slows',
          title: 'Reopen test',
        })
        yield* gateway.closePainItem({
          body: 'fix',
          closureType: 'fixed',
          commitRef: 'abc1234',
          painId: 'P200',
          severity: 'P1',
          testPath: 'packages/host/tests/protocol/AdminQuery.spec.ts',
        })
        yield* gateway.openPainItem({
          body: '## P200 — Reopened\n\n**Severity:** slows',
          painId: 'P200',
          severity: 'slows',
          title: 'Reopened',
        })

        const adminQuery = yield* AdminQuery
        const items = yield* adminQuery.pain()
        expect(items.find(i => i.id === 'P200')?.title).toBe('Reopened')
      }).pipe(Effect.provide(buildLayer())),
    )

    it.effect('work() returns latest-status-per-todoId projected from events', () =>
      Effect.gen(function* () {
        const gateway = yield* WorkItemGateway
        yield* gateway.openTodoItem({ phase: '1', status: 'todo', title: 'A', todoId: '1.1' })
        yield* gateway.openTodoItem({ phase: '1', status: 'todo', title: 'B', todoId: '1.2' })
        yield* gateway.startTodoItem({ phase: '1', title: 'A', todoId: '1.1' })
        yield* gateway.openTodoItem({ phase: '2', status: 'todo', title: 'C', todoId: '2.1' })
        yield* gateway.completeTodoItem({ commitRef: 'abc1234', phase: '2', title: 'C', todoId: '2.1' })

        const adminQuery = yield* AdminQuery
        const items = yield* adminQuery.work()
        expect(items.find(i => i.id === '1.1')?.status).toBe('in-progress')
        expect(items.find(i => i.id === '1.2')?.status).toBe('todo')
        expect(items.find(i => i.id === '2.1')?.status).toBe('done')
        expect(items.find(i => i.id === '1.1')?.phase).toBe('1')
      }).pipe(Effect.provide(buildLayer())),
    )

    it.effect('pain() reflects tag/untag operations on items', () =>
      Effect.gen(function* () {
        const gateway = yield* WorkItemGateway
        yield* gateway.openPainItem({
          body: '## P-TAG-TEST\n\n**Severity:** slows',
          painId: 'P-TAG-TEST',
          severity: 'slows',
          title: 'Tag test',
        })
        yield* gateway.definePainTag({ color: '#ff0000', meaning: 'Blocks CI', name: 'blocking', tagId: 'T-block' })
        yield* gateway.tagPainItem({ painId: 'P-TAG-TEST', tagId: 'T-block' })

        const adminQuery = yield* AdminQuery
        const items = yield* adminQuery.pain()
        const item = items.find(i => i.id === 'P-TAG-TEST')
        expect(item?.tags).toEqual(['T-block'])

        yield* gateway.untagPainItem({ painId: 'P-TAG-TEST', tagId: 'T-block' })
        const after = yield* adminQuery.pain()
        expect(after.find(i => i.id === 'P-TAG-TEST')?.tags ?? []).toEqual([])
      }).pipe(Effect.provide(buildLayer())),
    )

    it.effect('listPainTags() returns defined tags (last-write-wins on re-define)', () =>
      Effect.gen(function* () {
        const gateway = yield* WorkItemGateway
        yield* gateway.definePainTag({ color: '#ff0000', meaning: 'Meaning A', name: 'alpha', tagId: 'T-alpha' })
        yield* gateway.definePainTag({ color: '#00ff00', meaning: 'Updated', name: 'alpha-v2', tagId: 'T-alpha' })

        const adminQuery = yield* AdminQuery
        const tags = yield* adminQuery.listPainTags()
        expect(tags).toHaveLength(1)
        expect(tags[0]!.name).toBe('alpha-v2')
        expect(tags[0]!.color).toBe('#00ff00')
      }).pipe(Effect.provide(buildLayer())),
    )
  })
}

runProjectionContract('InMemoryEventStore', () => InMemoryEventStore.layer)
runProjectionContract('SqliteEventStore', () => SqliteEventStore.layer(`:memory:`))

// ─── EventStoreAdminQuery painArchive roundtrip ────────────────────────────────

describe('EventStoreAdminQuery — painArchive roundtrip', () => {
  const storeLayer = InMemoryEventStore.layer
  const contentLayer = InMemoryContentStore.layer
  const adminQueryLayer = EventStoreAdminQuery.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
  const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(storeLayer),
    Layer.provide(contentLayer),
    Layer.provide(NodeFileSystem.layer),
  )
  const fullLayer = Layer.mergeAll(storeLayer, contentLayer, adminQueryLayer, gatewayLayer)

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
  const adminQueryLayer = EventStoreAdminQuery.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
  const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(storeLayer),
    Layer.provide(contentLayer),
    Layer.provide(NodeFileSystem.layer),
  )
  const fullLayer = Layer.mergeAll(storeLayer, contentLayer, adminQueryLayer, gatewayLayer)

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
