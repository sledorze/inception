/**
 * AUTO grade policy for the L5 promotion snapshot.
 *
 * Concern boundary: this module is pure policy — given a snapshot, return
 * a verdict. It does NOT compute the snapshot. Independent of
 * `capabilityLifecycle.ts` and `workingMethodLifecycle.ts` so a future
 * change to the policy doesn't ripple through measurement code.
 */
import type { PromotionGrade, PromotionMetricsSnapshot } from './types.ts'

export const STALE_REVIEW_DAYS = 30

/**
 * Verdict policy:
 *   - `auto-fail`  when proposals exist but the oldest unresolved
 *      `CapabilityProposed` is older than `STALE_REVIEW_DAYS` (review
 *      backlog has stagnated).
 *   - `hybrid-low` when no proposals exist (Phase 4 cold) — not a failure,
 *      just informational.
 *   - `pass-auto`  otherwise.
 *
 * `proposed = 0` cannot auto-fail by construction: an irrelevant
 * `oldestUnresolvedAgeDays` (defaulted to 0 elsewhere) would otherwise
 * race against `STALE_REVIEW_DAYS`.
 */
export const gradePromotionMetrics = (snapshot: PromotionMetricsSnapshot): PromotionGrade => {
  if (snapshot.proposed > 0 && snapshot.oldestUnresolvedAgeDays > STALE_REVIEW_DAYS) {
    return 'auto-fail'
  }
  if (snapshot.proposed === 0) {
    return 'hybrid-low'
  }
  return 'pass-auto'
}
