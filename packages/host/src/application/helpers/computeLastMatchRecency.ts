/**
 * Days since last commit matching `grepPattern`, compared to `thresholdDays`.
 * Fails closed on no-match and on negative days (clock skew / future-dated).
 *
 * Generic — loop-specific bindings (L2 = `hunt`/14d, L5 = `Promoted`/30d, …)
 * compose this function with their own constants. Knows policy; not I/O.
 */
import { Clock, Effect } from 'effect'
import { GitLog, type GitLogError } from '../../ports/driven/GitLog.ts'

export type LastMatchRecencyResult = {
  readonly daysSince: number | null
  readonly lastSha: string | undefined
  readonly pass: boolean
  readonly thresholdDays: number
}

export const computeLastMatchRecency = (
  grepPattern: string,
  thresholdDays: number,
): Effect.Effect<LastMatchRecencyResult, GitLogError, GitLog> =>
  Effect.gen(function* () {
    const gitLog = yield* GitLog
    const commit = yield* gitLog.lastCommitMatching(grepPattern)
    const nowMs = yield* Clock.currentTimeMillis
    const daysSince = commit === undefined ? null : Math.floor((nowMs - commit.unixTs * 1000) / 86_400_000)
    return {
      daysSince,
      lastSha: commit?.sha.slice(0, 8),
      pass: daysSince !== null && daysSince >= 0 && daysSince <= thresholdDays,
      thresholdDays,
    }
  })
