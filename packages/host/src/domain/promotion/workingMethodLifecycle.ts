/**
 * Working-method-edit lifecycle: per-actor active + 24 h counts.
 *
 * Resolution events (`AgentMdAmended`, `WorkingMethodEditRejected`)
 * are emitted with `actor: 'claude'` (reviewer) in production; the
 * original proposer is recovered via the chain
 *   resolution.payload.proposalId
 *     → WorkingMethodEditProposed.contentHash
 *     → WorkingMethodEditProposed.actor
 * (see `correlate.ts` + `application/reviewDocumentEdits.ts`).
 *
 * Concern boundary: this module does NOT know about capability
 * proposals or grading.
 */
import { isPromotionActor, PER_ACTOR_KEYS, type PromotionActor } from './actors.ts'
import { extractProposalId, type EventLike } from './eventLike.ts'
import { indexProposalsByContentHash } from './correlate.ts'
import { isWithin24h, parseTime, TWENTY_FOUR_HOURS_MS } from './time.ts'
import type { PerActorMetrics } from './types.ts'

type Counters = Record<PromotionActor, { active: number; proposed24h: number; approved24h: number }>

const emptyCounters = (): Counters => ({
  alfred: { active: 0, approved24h: 0, proposed24h: 0 },
  claude: { active: 0, approved24h: 0, proposed24h: 0 },
  georges: { active: 0, approved24h: 0, proposed24h: 0 },
})

export const computeWorkingMethodLifecycle = (
  events: readonly EventLike[],
  nowMs: number,
): ReadonlyArray<PerActorMetrics> => {
  const counters = emptyCounters()
  const proposerIndex = indexProposalsByContentHash(events, 'WorkingMethodEditProposed', isPromotionActor)
  const openByActor: Record<PromotionActor, number> = { alfred: 0, claude: 0, georges: 0 }
  const resolvedByActor: Record<PromotionActor, number> = { alfred: 0, claude: 0, georges: 0 }

  for (const e of events) {
    if (e.kind === 'WorkingMethodEditProposed' && isPromotionActor(e.actor)) {
      openByActor[e.actor] += 1
      if (parseTime(e.occurredAt) >= nowMs - TWENTY_FOUR_HOURS_MS) {
        counters[e.actor].proposed24h += 1
      }
      continue
    }
    if (e.kind === 'WorkingMethodEditRejected' || e.kind === 'AgentMdAmended') {
      const pid = extractProposalId(e.payload)
      const entry = pid !== undefined ? proposerIndex.get(pid) : undefined
      if (entry !== undefined) {
        resolvedByActor[entry.actor] += 1
        if (e.kind === 'AgentMdAmended' && isWithin24h(e.occurredAt, nowMs)) {
          counters[entry.actor].approved24h += 1
        }
      }
    }
  }

  for (const actor of PER_ACTOR_KEYS) {
    counters[actor].active = Math.max(0, openByActor[actor] - resolvedByActor[actor])
  }

  return PER_ACTOR_KEYS.map(actor => ({
    activeWorkingMethodEdits: counters[actor].active,
    actor,
    approved24h: counters[actor].approved24h,
    proposed24h: counters[actor].proposed24h,
  }))
}
