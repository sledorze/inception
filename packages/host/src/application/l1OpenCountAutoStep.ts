/**
 * L1 PAIN open-count AUTO step — bound effect for `host:l1-open-count`.
 *
 * Reads the open PAIN item count via `AdminQuery.metrics()`; fails with
 * `HostStepError` when the count exceeds `OPEN_PAIN_FAIL_THRESHOLD`.
 *
 * Replaces the shell-script dispatch `scripts/loop-health.sh --l1-open-count`
 * in `l1FrictionFixWorkflow.ts` (TODO 17.5). Wired in `bind.ts` under
 * `L1_OPEN_COUNT_KEY`.
 *
 * Mirrors `l5PromotionAutoStep.ts`.
 */
import { Effect } from 'effect'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'
import { AdminQuery } from '../ports/driving/AdminQuery.ts'

export const L1_OPEN_COUNT_KEY = 'host:l1-open-count' as const

const OPEN_PAIN_FAIL_THRESHOLD = 4

export const l1OpenCountAutoStep: Effect.Effect<void, HostStepError, AdminQuery> = Effect.gen(function* () {
  const query = yield* AdminQuery
  const health = yield* query
    .metrics()
    .pipe(
      Effect.mapError(
        cause => new HostStepError({ detail: `AdminQuery error: ${String(cause)}`, key: L1_OPEN_COUNT_KEY }),
      ),
    )
  if (health.openPainItems > OPEN_PAIN_FAIL_THRESHOLD) {
    return yield* new HostStepError({
      detail: `PAIN backlog: ${health.openPainItems} open (target ≤${OPEN_PAIN_FAIL_THRESHOLD}) — loop not closing`,
      key: L1_OPEN_COUNT_KEY,
    })
  }
})
