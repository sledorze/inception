/**
 * Capability-proposal lifecycle: counts of `CapabilityProposed`,
 * `Promoted`, `CapabilityRejected` + the age of the oldest unresolved
 * proposal (the chain-aware signal the shell script can't compute).
 *
 * Concern boundary: this module does NOT know about per-actor metrics
 * or working-method edits. It only counts capability events and
 * computes one age scalar.
 */
import type { EventLike } from './eventLike.ts'
import { indexProposalsByContentHash, resolvedProposalIds } from './correlate.ts'
import { ageDaysSince } from './time.ts'

const RESOLUTION_KINDS: ReadonlySet<string> = new Set(['Promoted', 'CapabilityRejected'])

export type CapabilityLifecycleCounts = {
  readonly proposed: number
  readonly promoted: number
  readonly rejected: number
  readonly oldestUnresolvedAgeDays: number
}

// Any string actor is accepted for capability proposals — no per-actor
// filtering at this layer. Use a permissive predicate so `indexProposalsByContentHash`
// can be reused unchanged.
const anyActor = (_a: string): _a is string => true

export const computeCapabilityLifecycle = (events: readonly EventLike[], nowMs: number): CapabilityLifecycleCounts => {
  let proposed = 0
  let promoted = 0
  let rejected = 0
  for (const e of events) {
    if (e.kind === 'CapabilityProposed') {
      proposed += 1
    } else if (e.kind === 'Promoted') {
      promoted += 1
    } else if (e.kind === 'CapabilityRejected') {
      rejected += 1
    }
  }

  const proposalIndex = indexProposalsByContentHash(events, 'CapabilityProposed', anyActor)
  const resolved = resolvedProposalIds(events, RESOLUTION_KINDS)

  let oldestUnresolvedMs = nowMs
  for (const [contentHash, entry] of proposalIndex) {
    if (!resolved.has(contentHash) && entry.occurredAtMs < oldestUnresolvedMs) {
      oldestUnresolvedMs = entry.occurredAtMs
    }
  }
  return { oldestUnresolvedAgeDays: ageDaysSince(oldestUnresolvedMs, nowMs), promoted, proposed, rejected }
}

// SYNTHETIC VIOLATION: concern → concern cross-import.
