/**
 * Unit tests for `computeL2Recency` (TODO 17.5 / PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor`).
 *
 * Pins the AUTO signal the shell script's L2 block currently computes, but
 * via the typed Effect path that the L2 workflow will dispatch to.
 *
 * Cases:
 *  1. Fresh hunt within threshold → `pass: true`, days reported.
 *  2. Stale hunt outside threshold → `pass: false`, days reported.
 *  3. No hunt found → `pass: false`, daysSince null.
 *  4. Custom threshold respected.
 *  5. Custom grep pattern respected.
 */
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from '@effect/vitest'
import { computeL2Recency } from '../../src/application/computeL2Recency.ts'
import { InMemoryGitLog } from '../../src/adapters/driven/InMemoryGitLog.ts'

const SECONDS_PER_DAY = 86_400
const NOW_ISO = '2026-05-23T12:00:00.000Z'
const NOW_SEC = Math.floor(new Date(NOW_ISO).getTime() / 1000)

const commit = (daysAgo: number, body: string, sha = 'abc12345') => ({
  body,
  date: new Date((NOW_SEC - daysAgo * SECONDS_PER_DAY) * 1000).toISOString(),
  sha,
  unixTs: NOW_SEC - daysAgo * SECONDS_PER_DAY,
})

describe('computeL2Recency', () => {
  it.effect('pass=true when last hunt is within the 14-day threshold', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(new Date(NOW_ISO).getTime())
      const result = yield* computeL2Recency()
      expect(result.pass).toBe(true)
      expect(result.daysSince).toBe(5)
      expect(result.lastHuntSha).toBe('abc12345')
      expect(result.thresholdDays).toBe(14)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(5, 'feat(hunt): land oxlint rule')]))),
  )

  it.effect('pass=false when last hunt is older than the threshold', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(new Date(NOW_ISO).getTime())
      const result = yield* computeL2Recency()
      expect(result.pass).toBe(false)
      expect(result.daysSince).toBe(20)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(20, 'feat(hunt): outdated')]))),
  )

  it.effect('pass=false + daysSince=null when no hunt commit exists', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(new Date(NOW_ISO).getTime())
      const result = yield* computeL2Recency()
      expect(result.pass).toBe(false)
      expect(result.daysSince).toBeNull()
      expect(result.lastHuntSha).toBeUndefined()
    }).pipe(Effect.provide(InMemoryGitLog.layer([]))),
  )

  it.effect('respects a custom threshold', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(new Date(NOW_ISO).getTime())
      const result = yield* computeL2Recency({ thresholdDays: 3 })
      expect(result.pass).toBe(false)
      expect(result.daysSince).toBe(5)
      expect(result.thresholdDays).toBe(3)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(5, 'feat(hunt): land oxlint rule')]))),
  )

  it.effect('respects a custom grep pattern', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(new Date(NOW_ISO).getTime())
      const result = yield* computeL2Recency({ grepPattern: 'sweep' })
      expect(result.pass).toBe(true)
      expect(result.daysSince).toBe(2)
    }).pipe(
      Effect.provide(
        InMemoryGitLog.layer([commit(2, 'feat(sweep): clean stale fixtures'), commit(30, 'feat(hunt): old')]),
      ),
    ),
  )
})
