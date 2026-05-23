/**
 * Protocol contract test for the PromotionMetrics port.
 *
 * Parametrised over `InMemoryPromotionMetrics` (fast static fake) and
 * `EventStorePromotionMetrics` (production — sources from
 * `InMemoryEventStore` which is the in-memory cousin of the SQLite
 * adapter; the `query()` contract is parametrised in `EventStore.spec.ts`).
 *
 * Contract:
 *   - `read()` returns a snapshot whose totals match the events present.
 *   - For the EventStore-backed adapter: only the relevant kinds count.
 *   - For both: idempotent under repeat.
 */
import { Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from '@effect/vitest'
import { EventStorePromotionMetrics } from '../../src/adapters/driven/EventStorePromotionMetrics.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryPromotionMetrics } from '../../src/adapters/driven/InMemoryPromotionMetrics.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId, makeSessionId } from '../../src/domain/ids.ts'
import type { PromotionMetricsSnapshot } from '../../src/domain/promotionMetrics.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { PromotionMetrics } from '../../src/ports/driven/PromotionMetrics.ts'

const TS = '2026-05-23T12:00:00.000Z'
const NOW_MS = Date.parse(TS)

const sampleSnapshot: PromotionMetricsSnapshot = {
  oldestUnresolvedAgeDays: 0,
  perActor: [
    { activeWorkingMethodEdits: 0, actor: 'georges', approved24h: 0, proposed24h: 1 },
    { activeWorkingMethodEdits: 0, actor: 'alfred', approved24h: 1, proposed24h: 0 },
    { activeWorkingMethodEdits: 0, actor: 'claude', approved24h: 0, proposed24h: 0 },
  ],
  promoted: 1,
  proposed: 2,
  rejected: 1,
}

const STALE_TS = '2026-03-01T12:00:00.000Z' // ~80 days before NOW_MS
const RECENT_TS = '2026-05-22T12:00:00.000Z' // 1 day before NOW_MS

const seedCountsOnly = Effect.gen(function* () {
  const store = yield* EventStore
  const correlationId = makeCorrelationId('p-test')
  const sessionId = makeSessionId('p-test-session')
  yield* store.append({
    actor: 'georges',
    correlationId,
    kind: EventKind.CapabilityProposed,
    occurredAt: TS,
    payload: { code: '', description: '', name: 'tool-a', scope: [], tests: '' },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
  yield* store.append({
    actor: 'georges',
    correlationId,
    kind: EventKind.CapabilityProposed,
    occurredAt: TS,
    payload: { code: '', description: '', name: 'tool-b', scope: [], tests: '' },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
  yield* store.append({
    actor: 'claude',
    correlationId,
    kind: EventKind.Promoted,
    occurredAt: TS,
    payload: { proposalId: 'irrelevant' },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
})

/**
 * Seed two CapabilityProposed events: one with a matching Promoted (resolved),
 * one without (orphan). The orphan's age becomes `oldestUnresolvedAgeDays`.
 * Uses the real adapter's returned `contentHash` for the join — exercises the
 * chain-correlation end-to-end through `EventStorePromotionMetrics`.
 */
const seedChainCorrelation = Effect.gen(function* () {
  const store = yield* EventStore
  const correlationId = makeCorrelationId('p-chain')
  const sessionId = makeSessionId('p-chain-session')
  const stale = yield* store.append({
    actor: 'georges',
    correlationId,
    kind: EventKind.CapabilityProposed,
    occurredAt: STALE_TS,
    payload: { code: '', description: '', name: 'stale-tool', scope: [], tests: '' },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
  const fresh = yield* store.append({
    actor: 'georges',
    correlationId,
    kind: EventKind.CapabilityProposed,
    occurredAt: RECENT_TS,
    payload: { code: '', description: '', name: 'fresh-tool', scope: [], tests: '' },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
  yield* store.append({
    actor: 'claude',
    correlationId,
    kind: EventKind.Promoted,
    occurredAt: RECENT_TS,
    payload: { proposalId: fresh.contentHash },
    schemaV: 1,
    sessionId,
    storyRef: 'S2',
    tenantId: 'default',
  })
  return { freshContentHash: fresh.contentHash, staleContentHash: stale.contentHash }
})

const eventStoreLayer = Layer.unwrap(
  Effect.gen(function* () {
    yield* TestClock.setTime(NOW_MS)
    yield* seedCountsOnly
    return Layer.empty
  }),
).pipe(Layer.provideMerge(InMemoryEventStore.layer))

const eventStoreBackedLayer: Layer.Layer<PromotionMetrics> = EventStorePromotionMetrics.layer.pipe(
  Layer.provide(eventStoreLayer),
)

const chainCorrelationLayer: Layer.Layer<PromotionMetrics> = Layer.unwrap(
  Effect.gen(function* () {
    yield* TestClock.setTime(NOW_MS)
    yield* seedChainCorrelation
    return EventStorePromotionMetrics.layer
  }),
).pipe(Layer.provide(InMemoryEventStore.layer))

describe('PromotionMetrics protocol contract', () => {
  describe('InMemoryPromotionMetrics', () => {
    it.effect('read() returns the seeded snapshot', () =>
      Effect.gen(function* () {
        const port = yield* PromotionMetrics
        const r = yield* port.read()
        expect(r).toEqual(sampleSnapshot)
      }).pipe(Effect.provide(InMemoryPromotionMetrics.layer(sampleSnapshot))),
    )

    it.effect('read() is idempotent', () =>
      Effect.gen(function* () {
        const port = yield* PromotionMetrics
        const a = yield* port.read()
        const b = yield* port.read()
        expect(a).toEqual(b)
      }).pipe(Effect.provide(InMemoryPromotionMetrics.layer(sampleSnapshot))),
    )
  })

  describe('EventStorePromotionMetrics', () => {
    it.effect('read() reflects events appended to the EventStore', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW_MS)
        const port = yield* PromotionMetrics
        const r = yield* port.read()
        expect(r.proposed).toBe(2)
        expect(r.promoted).toBe(1)
        expect(r.rejected).toBe(0)
      }).pipe(Effect.provide(eventStoreBackedLayer)),
    )

    it.effect('read() is idempotent', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW_MS)
        const port = yield* PromotionMetrics
        const a = yield* port.read()
        const b = yield* port.read()
        expect(a).toEqual(b)
      }).pipe(Effect.provide(eventStoreBackedLayer)),
    )

    // End-to-end chain correlation: an orphan CapabilityProposed (no matching
    // Promoted/CapabilityRejected with the same contentHash) drives
    // `oldestUnresolvedAgeDays`. Without this scenario the value-add over the
    // count-based shell script is unit-tested but never exercised through the
    // real adapter pipeline.
    it.effect('read() surfaces oldest unresolved CapabilityProposed via real contentHash join', () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW_MS)
        const port = yield* PromotionMetrics
        const r = yield* port.read()
        expect(r.proposed).toBe(2)
        expect(r.promoted).toBe(1)
        // STALE_TS is ~83 days before NOW_MS — well over STALE_REVIEW_DAYS=30.
        expect(r.oldestUnresolvedAgeDays).toBeGreaterThanOrEqual(80)
      }).pipe(Effect.provide(chainCorrelationLayer)),
    )
  })
})
