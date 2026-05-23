/**
 * Shared deterministic time anchors for test fixtures.
 *
 * Use these instead of `new Date()` / `Date.now()` so tests are
 * TestClock-compatible and produce stable ISO strings.
 *
 * Anchor: 100 days from Unix epoch  (1970-04-11T00:00:00.000Z)
 */
import { DateTime, Duration } from 'effect'

/** Fixed DateTime anchor for deterministic test fixtures (100 days from epoch). */
export const NOW = DateTime.makeUnsafe(100 * 86_400_000)

/** Epoch-millis value of the fixed anchor. */
export const NOW_TS = 100 * 86_400_000

/** ISO-8601 string for the fixed anchor — use for `occurredAt` fixtures. */
export const FIXED_ISO = DateTime.formatIso(NOW)

/** ISO string N days before the anchor. */
export const daysAgoIso = (n: number): string => DateTime.formatIso(DateTime.subtractDuration(NOW, Duration.days(n)))

/** ISO string N days after the anchor. */
export const daysHenceIso = (n: number): string => DateTime.formatIso(DateTime.addDuration(NOW, Duration.days(n)))
