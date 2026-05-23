/**
 * L5 Capability-Proposal → Promotion AUTO step — bound effect for
 * `host:l5-promotion`.
 *
 * Reads the snapshot via `PromotionMetrics`; grades it; lifts the verdict
 * into `HostStepError | void`:
 *   - `pass-auto`  → unit (AUTO green)
 *   - `hybrid-low` → unit (no proposals yet; informational)
 *   - `auto-fail`  → HostStepError (stale review backlog: oldest
 *                    unresolved CapabilityProposed > STALE_REVIEW_DAYS)
 *
 * Mirrors `l3MutationAutoStep`. Per-actor + 24 h counts are surfaced by
 * the HYBRID step in the L5 workflow, not this AUTO step.
 *
 * Wired in `bind.ts` under `L5_PROMOTION_KEY`.
 */
import { Effect } from 'effect'
import { gradePromotionMetrics, STALE_REVIEW_DAYS } from '../domain/promotion/index.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'
import { PromotionMetrics } from '../ports/driven/PromotionMetrics.ts'

export const L5_PROMOTION_KEY = 'host:l5-promotion' as const

export const l5PromotionAutoStep: Effect.Effect<void, HostStepError, PromotionMetrics> = Effect.gen(function* () {
  const metrics = yield* PromotionMetrics
  const snapshot = yield* metrics
    .read()
    .pipe(
      Effect.mapError(
        cause => new HostStepError({ detail: `PromotionMetrics error: ${String(cause)}`, key: L5_PROMOTION_KEY }),
      ),
    )
  const grade = gradePromotionMetrics(snapshot)
  if (grade === 'auto-fail') {
    return yield* new HostStepError({
      detail:
        `review backlog stagnated: oldest unresolved CapabilityProposed is ` +
        `${snapshot.oldestUnresolvedAgeDays}d old (threshold ${STALE_REVIEW_DAYS}d, ${snapshot.proposed} proposed / ` +
        `${snapshot.promoted} promoted / ${snapshot.rejected} rejected)`,
      key: L5_PROMOTION_KEY,
    })
  }
})

// SYNTHETIC VIOLATION: deep import into promotion internals.
