/**
 * Unit tests for `computeLastMatchRecency` (TODO 17.5).
 *
 * Pins the days-since-last-matching-commit signal that meta-loop AUTO
 * checks (L2, L5, ...) dispatch to via the `GitLog` port.
 */
import { DateTime, Duration, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryGitLog } from '../../src/adapters/driven/InMemoryGitLog.ts'
import { computeLastMatchRecency } from '../../src/application/helpers/computeLastMatchRecency.ts'

// Absolute time is irrelevant — only `daysAgo` deltas matter. Anchor 100
// days after epoch so commit timestamps stay positive even with `daysAgo`
// of a few weeks.
const NOW = DateTime.makeUnsafe(100 * 86_400_000)

const commit = (daysAgo: number, body: string, sha = 'abc12345') => {
  const dt = DateTime.subtractDuration(NOW, Duration.days(daysAgo))
  return { body, date: DateTime.formatIso(dt), sha, unixTs: Math.floor(DateTime.toEpochMillis(dt) / 1000) }
}

const freezeClock = TestClock.setTime(DateTime.toEpochMillis(NOW))

describe('computeLastMatchRecency', () => {
  it.effect('pass=true when last match is within threshold', () =>
    Effect.gen(function* () {
      yield* freezeClock
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r).toEqual({ daysSince: 5, lastSha: 'abc12345', pass: true, thresholdDays: 14 })
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(5, 'feat(hunt): land oxlint rule')]))),
  )

  it.effect('pass=false when last match is older than threshold', () =>
    Effect.gen(function* () {
      yield* freezeClock
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r.pass).toBe(false)
      expect(r.daysSince).toBe(20)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(20, 'feat(hunt): outdated')]))),
  )

  it.effect('pass=false + daysSince=null when no match exists', () =>
    Effect.gen(function* () {
      yield* freezeClock
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r).toEqual({ daysSince: null, lastSha: undefined, pass: false, thresholdDays: 14 })
    }).pipe(Effect.provide(InMemoryGitLog.layer([]))),
  )

  it.effect('pass=false on negative daysSince (clock-skew / future commit)', () =>
    Effect.gen(function* () {
      yield* freezeClock
      const r = yield* computeLastMatchRecency('hunt', 14)
      expect(r.daysSince).toBeLessThan(0)
      expect(r.pass).toBe(false)
    }).pipe(Effect.provide(InMemoryGitLog.layer([commit(-3, 'feat(hunt): future-dated')]))),
  )

  it.effect('respects custom grep pattern (newest matching wins)', () =>
    Effect.gen(function* () {
      yield* freezeClock
      const r = yield* computeLastMatchRecency('sweep', 14)
      expect(r.pass).toBe(true)
      expect(r.daysSince).toBe(2)
    }).pipe(
      Effect.provide(InMemoryGitLog.layer([commit(2, 'feat(sweep): clean fixtures'), commit(30, 'feat(hunt): old')])),
    ),
  )
})
