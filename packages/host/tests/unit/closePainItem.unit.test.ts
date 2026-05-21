/**
 * Acceptance tests for closePainItem (P87 acceptance).
 *
 * Verifies:
 *  (a) 'fixed' closure with testPath: null → PainItemClosureError (if-absent failure mode)
 *  (b) 'fixed' closure with non-existent testPath → PainItemClosureError
 *  (c) 'fixed' closure with existing testPath → PainItemArchived event appended, bodyRef resolves
 *  (d) 'vocabulary-alignment' closure with testPath: null → success (no path check)
 *  (e) idempotent: closing the same item twice stores exactly one event (contentHash dedup)
 */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer, Schema } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { PainItemClosureError, closePainItem } from '../../src/application/closePainItem.ts'
import { PainItemArchivedPayload } from '../../src/domain/events.ts'
import { EventKind } from '../../src/domain/events.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryContentStore.layer, NodeFileSystem.layer)

const _run = <A>(eff: Effect.Effect<A, unknown, EventStore | ContentStore>) =>
  Effect.provide(eff, baseLayer).pipe(Effect.runPromise)

const existingPath = 'packages/host/tests/unit/closePainItem.unit.test.ts'
const missingPath = `packages/host/tests/unit/nonexistent-${randomUUID()}.unit.test.ts`

const baseInput = {
  body: '## P87\nSymptom: archive too big',
  commitRef: 'abc12345',
  repoRoot: REPO_ROOT,
}

describe('closePainItem', () => {
  it.effect("'fixed' closure with testPath: null is rejected", () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(
        closePainItem({ ...baseInput, closureType: 'fixed', painId: 'P87', severity: 'P2', testPath: null }),
      )
      expect(err).toBeInstanceOf(PainItemClosureError)
      expect((err as PainItemClosureError).reason).toMatch('non-null testPath')
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect("'fixed' closure with non-existent testPath is rejected", () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(
        closePainItem({ ...baseInput, closureType: 'fixed', painId: 'P87', severity: 'P2', testPath: missingPath }),
      )
      expect(err).toBeInstanceOf(PainItemClosureError)
      expect((err as PainItemClosureError).reason).toMatch('does not exist on disk')
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect("'fixed' closure with existing testPath appends PainItemArchived event", () =>
    Effect.gen(function* () {
      yield* closePainItem({
        ...baseInput,
        closureType: 'fixed',
        painId: 'P87',
        severity: 'P2',
        testPath: existingPath,
      })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)

      const event = events[0]!
      expect(event.actor).toBe('claude')
      expect(event.storyRef).toBe('PAIN')
      const payload = yield* Schema.decodeUnknownEffect(PainItemArchivedPayload)(event.payload).pipe(Effect.orDie)
      expect(payload.painId).toBe('P87')
      expect(payload.closureType).toBe('fixed')
      expect(payload.testPath).toBe(existingPath)
      expect(payload.bodyRef).toBeTypeOf('string')
      expect(payload.bodyRef.length).toBeGreaterThan(0)

      // bodyRef resolves in ContentStore
      const cs = yield* ContentStore
      const bytes = yield* cs.get(payload.bodyRef).pipe(Effect.orDie)
      expect(bytes).toBeDefined()
      expect(new TextDecoder().decode(bytes)).toContain('P87')
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect("'vocabulary-alignment' closure succeeds without any testPath", () =>
    Effect.gen(function* () {
      yield* closePainItem({
        ...baseInput,
        closureType: 'vocabulary-alignment',
        painId: 'P42',
        severity: 'P3',
        testPath: null,
      })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      expect(events[0]!.payload).toMatchObject({ closureType: 'vocabulary-alignment', painId: 'P42' })
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('closing the same item twice stores exactly one event (content-hash idempotency)', () =>
    Effect.gen(function* () {
      const input = {
        ...baseInput,
        closureType: 'fixed' as const,
        painId: 'P88',
        severity: 'P2' as const,
        testPath: existingPath,
      }
      yield* closePainItem(input)
      yield* closePainItem(input)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
    }).pipe(Effect.provide(baseLayer)),
  )
})
