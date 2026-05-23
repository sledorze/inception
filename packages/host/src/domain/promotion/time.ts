/**
 * Time arithmetic helpers shared by the L5 lifecycle computations.
 *
 * Raw millisecond math is acknowledged debt — see PAIN
 * `raw-time-arithmetic-in-tests-and-app`. Centralising it here lets the
 * fix land in one file once the Effect `Duration` migration happens.
 */

export const MS_PER_DAY = 86_400_000
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000

export const parseTime = (iso: string): number => Date.parse(iso)

export const isWithin24h = (eventIsoTs: string, nowMs: number): boolean =>
  parseTime(eventIsoTs) >= nowMs - TWENTY_FOUR_HOURS_MS

export const ageDaysSince = (eventMs: number, nowMs: number): number =>
  Math.max(0, Math.floor((nowMs - eventMs) / MS_PER_DAY))
