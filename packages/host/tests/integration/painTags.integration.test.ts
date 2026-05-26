/**
 * Acceptance test for P-pain-tags.
 *
 * Verifies the full tag lifecycle:
 *   1. definePainTag → tag appears in listPainTags projection.
 *   2. tagPainItem   → pain() projection includes the tag on the item.
 *   3. untagPainItem → tag removed from the item's tag set.
 *   4. Re-defining the same tagId (last-write-wins) → updated fields returned.
 */
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { EventStoreAdminQuery } from '../../src/adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')
const CORR = 'pain-tags-test' as CorrelationId

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const contentStoreLayer = InMemoryContentStore.layer
  const workItemGatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(contentStoreLayer),
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(NodePath.layer),
  )
  const adminQueryLayer = EventStoreAdminQuery.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(contentStoreLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workItemGatewayLayer, adminQueryLayer)
}

describe('PAIN tag lifecycle (P-pain-tags)', () => {
  it.effect('listPainTags returns empty before any tag is defined', () =>
    Effect.gen(function* () {
      const query = yield* AdminQuery
      const tags = yield* query.listPainTags().pipe(Effect.orDie)
      expect(tags).toHaveLength(0)
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('definePainTag → tag appears in listPainTags', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const query = yield* AdminQuery
      yield* gateway
        .definePainTag({ color: '#ff0000', meaning: 'Blocks CI', name: 'blocking', tagId: 'T-blocking' })
        .pipe(Effect.orDie)
      const tags = yield* query.listPainTags().pipe(Effect.orDie)
      expect(tags).toHaveLength(1)
      expect(tags[0]).toMatchObject({ name: 'blocking', tagId: 'T-blocking' })
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('tagPainItem → pain() projection includes the tag', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const query = yield* AdminQuery
      // Open a PAIN item first
      yield* gateway
        .openPainItem({
          actor: 'claude',
          body: '## P-test\n\nTest.',
          correlationId: CORR,
          painId: 'P-test-tag-target',
          severity: 'low',
          title: 'Tag target PAIN',
        })
        .pipe(Effect.orDie)
      yield* gateway
        .definePainTag({ color: '#0000ff', meaning: 'Test', name: 'test-tag', tagId: 'T-test' })
        .pipe(Effect.orDie)
      yield* gateway.tagPainItem({ painId: 'P-test-tag-target', tagId: 'T-test' }).pipe(Effect.orDie)

      const items = yield* query.pain().pipe(Effect.orDie)
      const item = items.find(i => i.id === 'P-test-tag-target')
      expect(item?.tags).toEqual(['T-test'])
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('untagPainItem → tag removed from pain() projection', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const query = yield* AdminQuery
      yield* gateway
        .openPainItem({
          actor: 'claude',
          body: '## P-untag\n\nTest.',
          correlationId: CORR,
          painId: 'P-test-untag',
          severity: 'low',
          title: 'Untag test PAIN',
        })
        .pipe(Effect.orDie)
      yield* gateway
        .definePainTag({ color: '#00ff00', meaning: 'Temp', name: 'temp', tagId: 'T-temp' })
        .pipe(Effect.orDie)
      yield* gateway.tagPainItem({ painId: 'P-test-untag', tagId: 'T-temp' }).pipe(Effect.orDie)
      yield* gateway.untagPainItem({ painId: 'P-test-untag', tagId: 'T-temp' }).pipe(Effect.orDie)

      const items = yield* query.pain().pipe(Effect.orDie)
      const item = items.find(i => i.id === 'P-test-untag')
      expect(item?.tags === undefined || item.tags.length === 0).toBe(true)
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('re-defining a tagId is last-write-wins — updated fields returned', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const query = yield* AdminQuery
      yield* gateway
        .definePainTag({ color: '#aaaaaa', meaning: 'v1', name: 'evolving', tagId: 'T-evolve' })
        .pipe(Effect.orDie)
      yield* gateway
        .definePainTag({ color: '#bbbbbb', meaning: 'v2', name: 'evolved', tagId: 'T-evolve' })
        .pipe(Effect.orDie)
      const tags = yield* query.listPainTags().pipe(Effect.orDie)
      const tag = tags.find(t => t.tagId === 'T-evolve')
      expect(tag?.name).toBe('evolved')
      expect(tag?.meaning).toBe('v2')
    }).pipe(Effect.provide(makeLayer())),
  )
})
