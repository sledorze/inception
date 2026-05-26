/**
 * Protocol contract test for the WorkItemGateway driving port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 * Covers: definePainTag, tagPainItem, untagPainItem, openPainItem, closePainItem, openTodoItem,
 * startTodoItem, completeTodoItem.
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { EventStoreAdminQuery } from '../../src/adapters/driving/EventStoreAdminQuery.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')

// ─── contract ─────────────────────────────────────────────────────────────────

function runContract(name: string, makeLayer: () => Layer.Layer<WorkItemGateway | AdminQuery>) {
  describe(name, () => {
    const run = <A, E>(eff: Effect.Effect<A, E, WorkItemGateway | AdminQuery>) => Effect.provide(eff, makeLayer())

    it.effect('openPainItem emits an event visible via AdminQuery.pain()', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.openPainItem({
            body: '## P-PROTO\n\n**Severity:** slows',
            painId: 'P-PROTO',
            severity: 'slows',
            title: 'Protocol test pain',
          })
          const query = yield* AdminQuery
          const items = yield* query.pain()
          expect(items.some(i => i.id === 'P-PROTO')).toBe(true)
        }),
      ),
    )

    it.effect('closePainItem removes item from pain() and adds it to painArchive()', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.openPainItem({
            body: '## P-CLOSE\n\n**Severity:** annoys',
            painId: 'P-CLOSE',
            severity: 'annoys',
            title: 'Close test',
          })
          yield* gateway.closePainItem({
            body: 'fixed it',
            closureType: 'fixed',
            commitRef: 'abc1234',
            painId: 'P-CLOSE',
            severity: 'P2',
            testPath: 'packages/host/tests/protocol/WorkItemGateway.spec.ts',
          })
          const query = yield* AdminQuery
          const open = yield* query.pain()
          expect(open.some(i => i.id === 'P-CLOSE')).toBe(false)
          const archived = yield* query.painArchive()
          expect(archived.some(i => i.painId === 'P-CLOSE')).toBe(true)
        }),
      ),
    )

    it.effect('definePainTag → listPainTags returns the tag (last-write-wins on re-define)', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.definePainTag({ color: '#ff0000', meaning: 'Blocks CI', name: 'blocking', tagId: 'T-block' })
          yield* gateway.definePainTag({
            color: '#cc0000',
            meaning: 'Updated meaning',
            name: 'blocking-v2',
            tagId: 'T-block',
          })
          const query = yield* AdminQuery
          const tags = yield* query.listPainTags()
          expect(tags).toHaveLength(1)
          expect(tags[0]!.tagId).toBe('T-block')
          expect(tags[0]!.name).toBe('blocking-v2')
        }),
      ),
    )

    it.effect('tagPainItem → pain() item carries the tag', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.openPainItem({
            body: '## P-TAG\n\n**Severity:** slows',
            painId: 'P-TAG',
            severity: 'slows',
            title: 'Tag target',
          })
          yield* gateway.definePainTag({ color: '#ff0000', meaning: 'test', name: 'test-tag', tagId: 'T-test' })
          yield* gateway.tagPainItem({ painId: 'P-TAG', tagId: 'T-test' })
          const query = yield* AdminQuery
          const items = yield* query.pain()
          expect(items.find(i => i.id === 'P-TAG')?.tags).toEqual(['T-test'])
        }),
      ),
    )

    it.effect('untagPainItem → tag removed from pain() item', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.openPainItem({
            body: '## P-UNTAG\n\n**Severity:** slows',
            painId: 'P-UNTAG',
            severity: 'slows',
            title: 'Untag target',
          })
          yield* gateway.definePainTag({ color: '#ff0000', meaning: 'test', name: 'test-tag', tagId: 'T-rm' })
          yield* gateway.tagPainItem({ painId: 'P-UNTAG', tagId: 'T-rm' })
          yield* gateway.untagPainItem({ painId: 'P-UNTAG', tagId: 'T-rm' })
          const query = yield* AdminQuery
          const items = yield* query.pain()
          expect(items.find(i => i.id === 'P-UNTAG')?.tags ?? []).toEqual([])
        }),
      ),
    )

    it.effect('openTodoItem + startTodoItem + completeTodoItem lifecycle', () =>
      run(
        Effect.gen(function* () {
          const gateway = yield* WorkItemGateway
          yield* gateway.openTodoItem({ phase: 'P1', status: 'todo', title: 'Proto task', todoId: 'T-PROTO' })
          yield* gateway.startTodoItem({ phase: 'P1', title: 'Proto task', todoId: 'T-PROTO' })
          yield* gateway.completeTodoItem({ commitRef: 'abc1234', phase: 'P1', title: 'Proto task', todoId: 'T-PROTO' })
          const query = yield* AdminQuery
          const work = yield* query.work()
          expect(work.find(i => i.id === 'T-PROTO')?.status).toBe('done')
        }),
      ),
    )
  })
}

// ─── adapter configurations ───────────────────────────────────────────────────

const makeEventStoreLayer = () => {
  const storeLayer = InMemoryEventStore.layer
  const contentLayer = InMemoryContentStore.layer
  const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(storeLayer),
    Layer.provide(contentLayer),
    Layer.provide(NodeFileSystem.layer),
  )
  const adminQueryLayer = EventStoreAdminQuery.layer.pipe(Layer.provide(storeLayer), Layer.provide(contentLayer))
  return Layer.mergeAll(gatewayLayer, adminQueryLayer)
}

runContract('EventStoreWorkItemGateway', makeEventStoreLayer)
