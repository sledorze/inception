/**
 * L2 Cycle-Hunt AUTO step — bound effect for the `host:l2-recency` key.
 *
 * Composes `computeLastMatchRecency` with the L2 constants (`'hunt'`, 14d)
 * and lifts the result into the `HostStepError | void` channel that
 * `runStep`'s registry dispatcher expects: pass → unit, fail → `HostStepError`.
 *
 * Wired in `bind.ts` under the registry key `host:l2-recency`.
 */
import { Effect } from 'effect'
import { computeLastMatchRecency } from './helpers/computeLastMatchRecency.ts'
import type { GitLog } from '../ports/driven/GitLog.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'

export const L2_RECENCY_KEY = 'host:l2-recency' as const
const L2_GREP = 'hunt' as const
const L2_THRESHOLD_DAYS = 14

export const l2RecencyAutoStep: Effect.Effect<void, HostStepError, GitLog> = computeLastMatchRecency(
  L2_GREP,
  L2_THRESHOLD_DAYS,
).pipe(
  Effect.mapError(cause => new HostStepError({ detail: `GitLog error: ${String(cause)}`, key: L2_RECENCY_KEY })),
  Effect.flatMap(r =>
    r.pass ?
      Effect.void
    : Effect.fail(
        new HostStepError({
          detail:
            r.daysSince === null ?
              `no commit matching '${L2_GREP}' found`
            : `last '${L2_GREP}' commit is ${r.daysSince} days ago (threshold ${r.thresholdDays})`,
          key: L2_RECENCY_KEY,
        }),
      ),
  ),
)
