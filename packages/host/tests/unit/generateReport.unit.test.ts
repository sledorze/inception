/**
 * Unit test for the generate-report tool (17.2b).
 *
 * Verifies:
 *  1. Policy gate blocks the tool when not permitted (AL.3 structural enforcement).
 *  2. On success: bytes land in ContentStore under `alfred-reports/<reportName>` ref,
 *     and an AlfredReportPublished event is emitted with the matching contentHash.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryPolicyGate } from '../../src/adapters/driven/InMemoryPolicyGate.ts'
import { generateReportHandler } from '../../src/adapters/driving/tools/generateReport.ts'
import { EventKind } from '../../src/domain/events.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const decoder = new TextDecoder()

const baseLayer = Layer.mergeAll(InMemoryContentStore.layer, InMemoryEventStore.layer)

describe('generate-report handler', () => {
  it.effect('rejects when the policy gate does not permit generate-report', () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(generateReportHandler({ content: 'x', reportName: 'r1' }))
      expect(err.message).toContain('no active policy permits')
    }).pipe(Effect.provide(Layer.merge(baseLayer, InMemoryPolicyGate.layer([])))),
  )

  it.effect('stores the content + ref and emits AlfredReportPublished on success', () =>
    Effect.gen(function* () {
      const result = yield* generateReportHandler({
        content: 'Synthesis: traces look healthy.',
        reportName: '2026-05-22-trace-review',
      })

      expect(result.ref).toBe('alfred-reports/2026-05-22-trace-review')
      expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/)

      const cs = yield* ContentStore
      const hash = yield* cs.refGet('alfred-reports/2026-05-22-trace-review').pipe(Effect.orDie)
      expect(hash).toBe(result.contentHash)
      const bytes = yield* cs.get(result.contentHash).pipe(Effect.orDie)
      expect(bytes !== undefined && decoder.decode(bytes)).toBe('Synthesis: traces look healthy.')

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.AlfredReportPublished] }).pipe(Effect.orDie)
      expect(events.length).toBe(1)
      const published = events[0]!
      expect(published.kind).toBe(EventKind.AlfredReportPublished)
      expect(published.storyRef).toBe('S5')
      const payload = published.payload as { contentHash: string; reportName: string }
      expect(payload.contentHash).toBe(result.contentHash)
      expect(payload.reportName).toBe('2026-05-22-trace-review')
    }).pipe(Effect.provide(Layer.merge(baseLayer, InMemoryPolicyGate.layer(['generate-report'])))),
  )
})
