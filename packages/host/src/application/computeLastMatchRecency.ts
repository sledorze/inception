/**
 * Days since last commit matching `grepPattern`, compared to `thresholdDays`.
 * Fails closed on no-match and on negative days (clock skew / future-dated).
 *
 * Generic — loop-specific bindings (L2 = `hunt`/14d, L5 = `Promoted`/30d, …)
 * are the caller's responsibility. This function knows policy; the `GitLog`
 * port knows I/O.
 */
import { Clock, Effect } from 'effect'
import { GitLog, type GitLogError } from '../ports/driven/GitLog.ts'

export type LastMatchRecencyResult = {
  readonly daysSince: number | null
  readonly lastSha: string | undefined
  readonly pass: boolean
  readonly thresholdDays: number
}

const SECONDS_PER_DAY = 86_400

export const computeLastMatchRecency = (
  grepPattern: string,
  thresholdDays: number,
): Effect.Effect<LastMatchRecencyResult, GitLogError, GitLog> =>
  Effect.gen(function* () {
    const gitLog = yield* GitLog
    const commit = yield* gitLog.lastCommitMatching(grepPattern)
    if (commit === undefined) {
      return { daysSince: null, lastSha: undefined, pass: false, thresholdDays }
    }
    const nowSec = Math.floor((yield* Clock.currentTimeMillis) / 1000)
    const daysSince = Math.floor((nowSec - commit.unixTs) / SECONDS_PER_DAY)
    return {
      daysSince,
      lastSha: commit.sha.slice(0, 8),
      pass: daysSince >= 0 && daysSince <= thresholdDays,
      thresholdDays,
    }
  })
