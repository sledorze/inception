/**
 * Read-only access to the L5 promotion-rate snapshot from the host trust
 * domain (TODO 17.5).
 *
 * Mirrors the `MutationReport` port shape (L3). The shell script
 * `scripts/loop-health.sh` reads these counts directly from
 * `packages/host/data/events.db`; the workflow primitive must migrate
 * the metric behind a typed port so it can be parametrised over
 * adapters (L2.14) and bound under `host:l5-promotion` in the
 * `HostStepRegistry`.
 *
 * The snapshot is produced by `computePromotionMetrics` in
 * `domain/promotionMetrics.ts`; adapters source the events (real
 * EventStore for production, in-memory list for tests).
 */
import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { PromotionMetricsSnapshot } from '../../domain/promotionMetrics.ts'

export const PromotionMetricsErrorTag = '@app/host/PromotionMetricsError' as const
export class PromotionMetricsError extends Schema.TaggedErrorClass<PromotionMetricsError>()(PromotionMetricsErrorTag, {
  detail: Schema.String,
}) {}

export class PromotionMetrics extends Context.Service<
  PromotionMetrics,
  {
    readonly read: () => Effect.Effect<PromotionMetricsSnapshot, PromotionMetricsError>
  }
>()('@app/host/ports/driven/PromotionMetrics') {}
