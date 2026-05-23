/**
 * Production `PromotionMetrics` adapter — sources the snapshot from the
 * real `EventStore`. Runs in the host trust domain (mirrors `NodeGitLog`
 * + `FileMutationReport`): meta-loop AUTO checks need cross-correlation
 * across event kinds that the sandbox can't reach.
 *
 * Query strategy: pull all events of the relevant kinds in one query
 * (no since-filter — totals are all-time; the 24 h windowing is applied
 * by the pure helper using `Clock.currentTimeMillis`).
 *
 * Failure mode: any `EventStoreError` is lifted to
 * `PromotionMetricsError` so the L5 AUTO step surfaces a precise reason
 * rather than dying as a Defect.
 *
 * Deferred (performance): the query has no `limit` and no projection;
 * `CapabilityProposed.payload` holds the proposed code + tests, which
 * materialise into memory even though the helper only uses `kind`,
 * `actor`, `occurredAt`, `contentHash`, and `payload.proposalId`. Fine
 * for Phase-4 traffic; revisit if the event store grows beyond ~10 k
 * proposal-related events. Would warrant a projection arg on
 * `EventStore.query()`.
 */
import { Clock, Effect, Layer } from 'effect'
import { computePromotionMetrics } from '../../domain/promotionMetrics.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { PromotionMetrics, PromotionMetricsError } from '../../ports/driven/PromotionMetrics.ts'

const KINDS = [
  'CapabilityProposed',
  'Promoted',
  'CapabilityRejected',
  'WorkingMethodEditProposed',
  'WorkingMethodEditRejected',
  'AgentMdAmended',
] as const

export const EventStorePromotionMetrics = {
  layer: Layer.effect(
    PromotionMetrics,
    Effect.gen(function* () {
      const store = yield* EventStore
      return PromotionMetrics.of({
        read: () =>
          Effect.gen(function* () {
            const events = yield* store
              .query({ kind: [...KINDS] })
              .pipe(Effect.mapError(cause => new PromotionMetricsError({ detail: `query: ${String(cause)}` })))
            const nowMs = yield* Clock.currentTimeMillis
            return computePromotionMetrics(events, nowMs)
          }),
      })
    }),
  ),
}
