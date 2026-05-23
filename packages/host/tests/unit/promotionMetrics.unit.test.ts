/**
 * Unit tests for the pure L5 helpers in `domain/promotionMetrics.ts`.
 * Migrates the count-based shell-script verdict + adds chain-aware
 * stale-backlog detection — fixtures pin both surfaces.
 */
import { describe, expect, it } from 'vitest'
import {
  computePromotionMetrics,
  gradePromotionMetrics,
  STALE_REVIEW_DAYS,
  type EventLike,
} from '../../src/domain/promotionMetrics.ts'

const NOW = Date.parse('2026-05-23T12:00:00Z')
const HOURS_AGO = (h: number): string => new Date(NOW - h * 60 * 60 * 1000).toISOString()
const DAYS_AGO = (d: number): string => new Date(NOW - d * 24 * 60 * 60 * 1000).toISOString()

describe('computePromotionMetrics', () => {
  it('returns zeros on empty trace', () => {
    const r = computePromotionMetrics([], NOW)
    expect(r.proposed).toBe(0)
    expect(r.promoted).toBe(0)
    expect(r.rejected).toBe(0)
    expect(r.oldestUnresolvedAgeDays).toBe(0)
    expect(r.perActor.map(p => p.activeWorkingMethodEdits)).toEqual([0, 0, 0])
  })

  it('counts CapabilityProposed / Promoted / CapabilityRejected', () => {
    const events: EventLike[] = [
      { actor: 'georges', contentHash: 'h1', kind: 'CapabilityProposed', occurredAt: DAYS_AGO(2) },
      { actor: 'georges', contentHash: 'h2', kind: 'CapabilityProposed', occurredAt: DAYS_AGO(1) },
      { actor: 'claude', kind: 'Promoted', occurredAt: DAYS_AGO(1), payload: { proposalId: 'h1' } },
      { actor: 'claude', kind: 'CapabilityRejected', occurredAt: HOURS_AGO(1), payload: { proposalId: 'h2' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    expect(r.proposed).toBe(2)
    expect(r.promoted).toBe(1)
    expect(r.rejected).toBe(1)
    expect(r.oldestUnresolvedAgeDays).toBe(0)
  })

  it('flags oldest unresolved CapabilityProposed by contentHash → payload.proposalId', () => {
    const events: EventLike[] = [
      { actor: 'georges', contentHash: 'h1', kind: 'CapabilityProposed', occurredAt: DAYS_AGO(45) },
      { actor: 'georges', contentHash: 'h2', kind: 'CapabilityProposed', occurredAt: DAYS_AGO(2) },
      { actor: 'claude', kind: 'Promoted', occurredAt: DAYS_AGO(1), payload: { proposalId: 'h2' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    expect(r.oldestUnresolvedAgeDays).toBe(45)
  })

  it('per-actor 24 h counts only events younger than 24 h', () => {
    const events: EventLike[] = [
      { actor: 'georges', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(1) },
      { actor: 'georges', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(48) },
      { actor: 'alfred', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(2) },
      { actor: 'alfred', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(1) },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(36) },
    ]
    const r = computePromotionMetrics(events, NOW)
    const georges = r.perActor.find(p => p.actor === 'georges')
    const alfred = r.perActor.find(p => p.actor === 'alfred')
    const claude = r.perActor.find(p => p.actor === 'claude')
    expect(georges?.proposed24h).toBe(1) // 1 in-window, 1 out
    expect(alfred?.proposed24h).toBe(1)
    expect(alfred?.approved24h).toBe(1)
    expect(claude?.approved24h).toBe(0) // 36h ago is out of window
  })

  it('active count = proposed - (approved | rejected) per actor, clamped ≥0', () => {
    const events: EventLike[] = [
      { actor: 'georges', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(72) },
      { actor: 'georges', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(48) },
      { actor: 'georges', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(24) },
      { actor: 'alfred', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(10) },
      { actor: 'alfred', kind: 'WorkingMethodEditRejected', occurredAt: HOURS_AGO(5) },
    ]
    const r = computePromotionMetrics(events, NOW)
    expect(r.perActor.find(p => p.actor === 'georges')?.activeWorkingMethodEdits).toBe(1) // 2-1=1
    expect(r.perActor.find(p => p.actor === 'alfred')?.activeWorkingMethodEdits).toBe(0) // 1-1=0
    expect(r.perActor.find(p => p.actor === 'claude')?.activeWorkingMethodEdits).toBe(0)
  })

  it('ignores non-promotion actors for per-actor counts', () => {
    const events: EventLike[] = [
      { actor: 'host', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(1) },
      { actor: 'user', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(1) },
    ]
    const r = computePromotionMetrics(events, NOW)
    expect(r.perActor.every(p => p.proposed24h === 0 && p.approved24h === 0)).toBe(true)
  })
})

describe('gradePromotionMetrics', () => {
  const base = {
    oldestUnresolvedAgeDays: 0,
    perActor: [],
    promoted: 0,
    proposed: 0,
    rejected: 0,
  }

  it('returns hybrid-low when no proposals exist', () => {
    expect(gradePromotionMetrics(base)).toBe('hybrid-low')
  })

  it('returns pass-auto when proposals exist and backlog is fresh', () => {
    expect(gradePromotionMetrics({ ...base, oldestUnresolvedAgeDays: 5, promoted: 1, proposed: 1 })).toBe('pass-auto')
  })

  it('returns auto-fail when oldest unresolved > STALE_REVIEW_DAYS', () => {
    expect(
      gradePromotionMetrics({
        ...base,
        oldestUnresolvedAgeDays: STALE_REVIEW_DAYS + 1,
        proposed: 1,
      }),
    ).toBe('auto-fail')
  })

  it('does not auto-fail when proposed = 0, even with old (irrelevant) age field', () => {
    expect(gradePromotionMetrics({ ...base, oldestUnresolvedAgeDays: STALE_REVIEW_DAYS + 100 })).toBe('hybrid-low')
  })
})
