/**
 * L2 Cycle-Hunt recency check (TODO 17.5 / PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor`).
 *
 * Computes "days since last hunt commit" — the AUTO signal currently
 * implemented in `scripts/loop-health.sh` as `git log --grep=hunt`. Lifts
 * the metric into typed Effect via the `GitLog` port so the L2 workflow's
 * AUTO step can dispatch here instead of shelling out under the sandbox.
 */
import { Clock, Effect } from 'effect'
import { GitLog, type GitLogError } from '../ports/driven/GitLog.ts'

const SECONDS_PER_DAY = 86_400
const DEFAULT_THRESHOLD_DAYS = 14

export type L2RecencyResult = {
  readonly /** Days elapsed since last hunt commit; `null` if no matching commit found. */ daysSince: number | null
  readonly /** Last hunt commit SHA (short, 8 chars); `undefined` if none found. */ lastHuntSha: string | undefined
  readonly /** True if within threshold (and a hunt was found). */ pass: boolean
  readonly /** Threshold the check was evaluated against. */ thresholdDays: number
}

export type L2RecencyOptions = {
  readonly grepPattern?: string
  readonly thresholdDays?: number
}

export const computeL2Recency = (options: L2RecencyOptions = {}): Effect.Effect<L2RecencyResult, GitLogError, GitLog> =>
  Effect.gen(function* () {
    const gitLog = yield* GitLog
    const grepPattern = options.grepPattern ?? 'hunt'
    const thresholdDays = options.thresholdDays ?? DEFAULT_THRESHOLD_DAYS
    const commit = yield* gitLog.lastCommitMatching(grepPattern)
    if (commit === undefined) {
      return { daysSince: null, lastHuntSha: undefined, pass: false, thresholdDays }
    }
    const nowMs = yield* Clock.currentTimeMillis
    const nowSec = Math.floor(nowMs / 1000)
    const daysSince = Math.floor((nowSec - commit.unixTs) / SECONDS_PER_DAY)
    return {
      daysSince,
      lastHuntSha: commit.sha.slice(0, 8),
      pass: daysSince <= thresholdDays,
      thresholdDays,
    }
  })
