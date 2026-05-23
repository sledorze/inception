/**
 * Pure helpers for the L5 Capability-Proposal → Promotion loop (TODO 17.5).
 *
 * Migrates the count-based snapshot from `scripts/loop-health.sh` L5 to a
 * typed Workflow + adds a chain-aware signal the shell can't compute:
 * the age of the **oldest unresolved CapabilityProposed event** (no
 * matching Promoted / CapabilityRejected with the same `proposalId`).
 * Review backlog older than `STALE_REVIEW_DAYS = 30` is a real
 * loop-not-closing signal (§3.5 R bootstrap pattern).
 *
 * The shape mirrors what the shell script reports today:
 *   proposed/promoted/rejected totals + per-actor 24 h counts
 * plus the new `oldestUnresolvedAgeDays` field.
 *
 * `AgentActor` is used for the per-actor breakdown (georges / alfred /
 * claude). User / host / supervisor / monitor / witness are intentionally
 * excluded — they are infrastructure roles, not improvement actors.
 *
 * Mirrors `domain/mutationGrade.ts` (L3 slice).
 */

export const PER_ACTOR_KEYS = ['georges', 'alfred', 'claude'] as const
export type PromotionActor = (typeof PER_ACTOR_KEYS)[number]

export const STALE_REVIEW_DAYS = 30
const MS_PER_DAY = 86_400_000
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000

export type PromotionMetricsSnapshot = {
  readonly proposed: number
  readonly promoted: number
  readonly rejected: number
  /** Age of the oldest CapabilityProposed event without a matching Promoted / Rejected. */
  readonly oldestUnresolvedAgeDays: number
  readonly perActor: ReadonlyArray<{
    readonly actor: PromotionActor
    /** Currently-open WorkingMethodEditProposed (no AgentMdAmended / WorkingMethodEditRejected). */
    readonly activeWorkingMethodEdits: number
    /** WorkingMethodEditProposed within the last 24 h. */
    readonly proposed24h: number
    /** AgentMdAmended within the last 24 h. */
    readonly approved24h: number
  }>
}

/**
 * Minimal shape consumed from `StoredEvent`. Kept narrow so the helper is
 * unit-testable from object literals without dragging in the EventStore.
 */
export type EventLike = {
  readonly kind: string
  readonly actor: string
  readonly occurredAt: string
  readonly contentHash?: string
  readonly payload?: unknown
}

const isPromotionActor = (a: string): a is PromotionActor => PER_ACTOR_KEYS.includes(a as PromotionActor)

const parseTime = (iso: string): number => Date.parse(iso)

const extractProposalId = (payload: unknown): string | undefined => {
  if (payload === null || typeof payload !== 'object') {
    return undefined
  }
  const p = payload as { readonly proposalId?: unknown }
  return typeof p.proposalId === 'string' ? p.proposalId : undefined
}

export const computePromotionMetrics = (events: readonly EventLike[], nowMs: number): PromotionMetricsSnapshot => {
  let proposed = 0
  let promoted = 0
  let rejected = 0
  const resolvedProposalIds = new Set<string>()
  const proposedTimeByContentHash = new Map<string, number>()

  // Per-actor counters, keyed by PromotionActor.
  const perActor: Record<PromotionActor, { active: number; proposed24h: number; approved24h: number }> = {
    alfred: { active: 0, approved24h: 0, proposed24h: 0 },
    claude: { active: 0, approved24h: 0, proposed24h: 0 },
    georges: { active: 0, approved24h: 0, proposed24h: 0 },
  }

  // Working-method-edit resolution tracking. Crucially: in production, both
  // `AgentMdAmended` and `WorkingMethodEditRejected` are emitted with
  // `actor: 'claude'` (the reviewer) — see `application/reviewDocumentEdits.ts`.
  // The original proposer is recoverable only via the chain
  //   <ResolutionEvent>.payload.proposalId → WorkingMethodEditProposed.contentHash
  //   → WorkingMethodEditProposed.actor
  // (same pattern as CapabilityProposed ↔ Promoted/Rejected). Crediting `e.actor`
  // on the resolution event would silently keep the proposer's count perpetually
  // open. Track the WMEProposed by contentHash and join on resolution.
  const wmeProposerByContentHash = new Map<string, PromotionActor>()
  const wmeOpenByActor: Record<PromotionActor, number> = { alfred: 0, claude: 0, georges: 0 }
  const wmeResolvedByActor: Record<PromotionActor, number> = { alfred: 0, claude: 0, georges: 0 }

  for (const e of events) {
    switch (e.kind) {
      case 'CapabilityProposed':
        proposed += 1
        if (typeof e.contentHash === 'string') {
          proposedTimeByContentHash.set(e.contentHash, parseTime(e.occurredAt))
        }
        break
      case 'Promoted': {
        promoted += 1
        const pid = extractProposalId(e.payload)
        if (pid !== undefined) {
          resolvedProposalIds.add(pid)
        }
        break
      }
      case 'CapabilityRejected': {
        rejected += 1
        const pid = extractProposalId(e.payload)
        if (pid !== undefined) {
          resolvedProposalIds.add(pid)
        }
        break
      }
      case 'WorkingMethodEditProposed':
        if (isPromotionActor(e.actor)) {
          wmeOpenByActor[e.actor] += 1
          if (typeof e.contentHash === 'string') {
            wmeProposerByContentHash.set(e.contentHash, e.actor)
          }
          if (parseTime(e.occurredAt) >= nowMs - TWENTY_FOUR_HOURS_MS) {
            perActor[e.actor].proposed24h += 1
          }
        }
        break
      case 'WorkingMethodEditRejected': {
        const pid = extractProposalId(e.payload)
        const proposer = pid !== undefined ? wmeProposerByContentHash.get(pid) : undefined
        if (proposer !== undefined) {
          wmeResolvedByActor[proposer] += 1
        }
        break
      }
      case 'AgentMdAmended': {
        const pid = extractProposalId(e.payload)
        const proposer = pid !== undefined ? wmeProposerByContentHash.get(pid) : undefined
        if (proposer !== undefined) {
          wmeResolvedByActor[proposer] += 1
          if (parseTime(e.occurredAt) >= nowMs - TWENTY_FOUR_HOURS_MS) {
            perActor[proposer].approved24h += 1
          }
        }
        break
      }
      default:
        break
    }
  }

  // Active = proposed - resolved (clamped to ≥0; mismatches reflect orphaned
  // resolution events without a preceding WMEProposed in the queried window).
  for (const actor of PER_ACTOR_KEYS) {
    perActor[actor].active = Math.max(0, wmeOpenByActor[actor] - wmeResolvedByActor[actor])
  }

  // Oldest unresolved CapabilityProposed.
  let oldestUnresolvedMs = nowMs
  for (const [contentHash, ts] of proposedTimeByContentHash) {
    if (!resolvedProposalIds.has(contentHash) && ts < oldestUnresolvedMs) {
      oldestUnresolvedMs = ts
    }
  }
  const oldestUnresolvedAgeDays = Math.max(0, Math.floor((nowMs - oldestUnresolvedMs) / MS_PER_DAY))

  return {
    oldestUnresolvedAgeDays,
    perActor: PER_ACTOR_KEYS.map(actor => ({
      activeWorkingMethodEdits: perActor[actor].active,
      actor,
      approved24h: perActor[actor].approved24h,
      proposed24h: perActor[actor].proposed24h,
    })),
    promoted,
    proposed,
    rejected,
  }
}

export type PromotionGrade = 'pass-auto' | 'hybrid-low' | 'auto-fail'

/**
 * AUTO grade for L5:
 *   - `auto-fail`  when the review backlog has stagnated (oldest unresolved
 *      CapabilityProposed > `STALE_REVIEW_DAYS`).
 *   - `hybrid-low` when no proposals exist yet (Phase 4 active but cold).
 *   - `pass-auto`  otherwise.
 *
 * `proposed` of 0 is not a failure today — Phase 4 was completed against
 * the test fixture; production traffic accumulates incrementally.
 */
export const gradePromotionMetrics = (snapshot: PromotionMetricsSnapshot): PromotionGrade => {
  if (snapshot.proposed > 0 && snapshot.oldestUnresolvedAgeDays > STALE_REVIEW_DAYS) {
    return 'auto-fail'
  }
  if (snapshot.proposed === 0) {
    return 'hybrid-low'
  }
  return 'pass-auto'
}
