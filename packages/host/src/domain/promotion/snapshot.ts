/**
 * Aggregator: combines the capability-lifecycle counts with the
 * working-method per-actor metrics into a single `PromotionMetricsSnapshot`.
 *
 * This module is the only one allowed to import both
 * `capabilityLifecycle.ts` and `workingMethodLifecycle.ts` — the dep-cruiser
 * `promotion-concerns-isolated` rule blocks cross-imports between concern
 * siblings (see `packages/arch-dsl/src/model.ts`).
 */
import { computeCapabilityLifecycle } from './capabilityLifecycle.ts'
import type { EventLike } from './eventLike.ts'
import { computeWorkingMethodLifecycle } from './workingMethodLifecycle.ts'
import type { PromotionMetricsSnapshot } from './types.ts'

export const computePromotionMetrics = (events: readonly EventLike[], nowMs: number): PromotionMetricsSnapshot => {
  const capability = computeCapabilityLifecycle(events, nowMs)
  const perActor = computeWorkingMethodLifecycle(events, nowMs)
  return {
    oldestUnresolvedAgeDays: capability.oldestUnresolvedAgeDays,
    perActor,
    promoted: capability.promoted,
    proposed: capability.proposed,
    rejected: capability.rejected,
  }
}
