/**
 * In-memory `PromotionMetrics` adapter for tests.
 *
 * Wraps a static `PromotionMetricsSnapshot` into the port shape. Tests
 * use this to drive the L5 AUTO step through its
 * pass-auto / hybrid-low / auto-fail branches without touching the
 * event store.
 */
import { Effect, Layer } from 'effect'
import { PromotionMetrics } from '../../ports/driven/PromotionMetrics.ts'
import type { PromotionMetricsSnapshot } from '../../domain/promotionMetrics.ts'

export const InMemoryPromotionMetrics = {
  layer: (snapshot: PromotionMetricsSnapshot) =>
    Layer.effect(
      PromotionMetrics,
      Effect.succeed(
        PromotionMetrics.of({
          read: () => Effect.succeed(snapshot),
        }),
      ),
    ),
}
