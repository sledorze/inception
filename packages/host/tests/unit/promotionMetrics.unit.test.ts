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

  it('per-actor 24 h counts join AgentMdAmended back to the proposer via payload.proposalId', () => {
    // Production-faithful fixture: AgentMdAmended actor is always 'claude'
    // (the reviewer); the proposer is recovered via the contentHash chain.
    const events: EventLike[] = [
      { actor: 'georges', contentHash: 'g-recent', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(1) },
      { actor: 'georges', contentHash: 'g-old', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(48) },
      { actor: 'alfred', contentHash: 'a-prop', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(2) },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(1), payload: { proposalId: 'a-prop' } },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(36), payload: { proposalId: 'g-old' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    const georges = r.perActor.find(p => p.actor === 'georges')
    const alfred = r.perActor.find(p => p.actor === 'alfred')
    expect(georges?.proposed24h).toBe(1) // 1 in-window, 1 out
    expect(alfred?.proposed24h).toBe(1)
    // alfred's WME (a-prop) was approved within 24h → alfred.approved24h = 1
    expect(alfred?.approved24h).toBe(1)
    // georges's old WME (g-old) was approved 36h ago — out of window
    expect(georges?.approved24h).toBe(0)
  })

  it('active count credits the proposer (not the reviewer) via payload.proposalId join', () => {
    // Production-faithful: reviewers are 'claude'; proposers are georges / alfred.
    const events: EventLike[] = [
      { actor: 'georges', contentHash: 'g1', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(72) },
      { actor: 'georges', contentHash: 'g2', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(48) },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(24), payload: { proposalId: 'g1' } },
      { actor: 'alfred', contentHash: 'a1', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(10) },
      { actor: 'claude', kind: 'WorkingMethodEditRejected', occurredAt: HOURS_AGO(5), payload: { proposalId: 'a1' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    // georges proposed 2 (g1, g2), claude approved g1 → georges.active = 1
    expect(r.perActor.find(p => p.actor === 'georges')?.activeWorkingMethodEdits).toBe(1)
    // alfred proposed 1 (a1), claude rejected a1 → alfred.active = 0
    expect(r.perActor.find(p => p.actor === 'alfred')?.activeWorkingMethodEdits).toBe(0)
    // claude is a reviewer here, not a proposer → claude.active = 0
    expect(r.perActor.find(p => p.actor === 'claude')?.activeWorkingMethodEdits).toBe(0)
  })

  it('resolution events with unknown proposalId leave open counts unchanged', () => {
    // Orphan resolution (resolution event references a WMEProposed not in the
    // queried window) — must not corrupt active counts by going negative.
    const events: EventLike[] = [
      { actor: 'georges', contentHash: 'g1', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(1) },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(1), payload: { proposalId: 'unknown' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    expect(r.perActor.find(p => p.actor === 'georges')?.activeWorkingMethodEdits).toBe(1)
  })

  it('ignores non-promotion actors as proposers', () => {
    const events: EventLike[] = [
      { actor: 'host', contentHash: 'h1', kind: 'WorkingMethodEditProposed', occurredAt: HOURS_AGO(1) },
      { actor: 'claude', kind: 'AgentMdAmended', occurredAt: HOURS_AGO(1), payload: { proposalId: 'h1' } },
    ]
    const r = computePromotionMetrics(events, NOW)
    // host is filtered out as a proposer → no proposer recorded → resolution is orphaned
    expect(r.perActor.every(p => p.proposed24h === 0 && p.approved24h === 0)).toBe(true)
    expect(r.perActor.every(p => p.activeWorkingMethodEdits === 0)).toBe(true)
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
