/**
 * Unit tests for `computeLastMatchRecency` (TODO 17.5).
 *
 * Pins the days-since-last-matching-commit signal that meta-loop AUTO
 * checks (L2, L5, ...) dispatch to via the `GitLog` port.
 */
import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryGitLog } from '../../src/adapters/driven/InMemoryGitLog.ts'
import { computeLastMatchRecency } from '../../src/application/computeLastMatchRecency.ts'

const SECONDS_PER_DAY = 86_400
const NOW_ISO = '2026-05-23T12:00:00.000Z'
const NOW_SEC = Math.floor(new Date(NOW_ISO).getTime() / 1000)

const commit = (daysAgo: number, body: string, sha = 'abc12345') => ({
  body,
  date: new Date((NOW_SEC - daysAgo * SECONDS_PER_DAY) * 1000).toISOString(),
  sha,
  unixTs: NOW_SEC - daysAgo * SECONDS_PER_DAY,
})

const at = (iso: string) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(new Date(iso).getTime())
  })

describe('computeLastMatchRecency', () => {
  it.effect('pass=true when last match is within threshold', () =>
    Effect.gen(function* () {
      yield* at(NOW_ISO)
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r).toEqual({ daysSince: 5, lastSha: 'abc12345', pass: true, thresholdDays: 14 })
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(5, 'feat(hunt): land oxlint rule')]))),
  )

  it.effect('pass=false when last match is older than threshold', () =>
    Effect.gen(function* () {
      yield* at(NOW_ISO)
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r.pass).toBe(false)
      expect(r.daysSince).toBe(20)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(20, 'feat(hunt): outdated')]))),
  )

  it.effect('pass=false + daysSince=null when no match exists', () =>
    Effect.gen(function* () {
      yield* at(NOW_ISO)
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r).toEqual({ daysSince: null, lastSha: undefined, pass: false, thresholdDays: 14 })
    }).pipe(Effect.provide(InMemoryGitLog.layer([]))),
  )

  it.effect('pass=false on negative daysSince (clock-skew / future commit)', () =>
    Effect.gen(function* () {
      yield* at(NOW_ISO)
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r.daysSince).toBeLessThan(0)
      expect(r.pass).toBe(false)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(-3, 'feat(hunt): future-dated')]))),
  )

  it.effect('respects custom grep pattern (newest matching wins)', () =>
    Effect.gen(function* () {
      yield* at(NOW_ISO)
      const r = yield* computeLastMatchRecency('sweep', 14)
      expect(r.pass).toBe(true)
      expect(r.daysSince).toBe(2)
    }).pipe(
      Effect.provide(InMemoryGitLog.layer([commit(2, 'feat(sweep): clean fixtures'), commit(30, 'feat(hunt): old')])),
    ),
  )
})
