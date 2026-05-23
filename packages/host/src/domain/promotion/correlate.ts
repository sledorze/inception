/**
 * Generic propose → resolve chain primitive.
 *
 * Both the capability lifecycle (`CapabilityProposed` ↔ `Promoted` /
 * `CapabilityRejected`) and the working-method lifecycle
 * (`WorkingMethodEditProposed` ↔ `AgentMdAmended` /
 * `WorkingMethodEditRejected`) share the same chain shape:
 *   - A propose-event carries the natural key in `contentHash`.
 *   - A resolution-event carries the proposer's `contentHash` as
 *     `payload.proposalId`.
 *
 * Crucially: resolution events are emitted by the reviewer
 * (`actor: 'claude'`), not the proposer. Recovering the proposer's actor
 * therefore requires this join — counting `e.actor` on the resolution
 * event would silently credit the wrong actor. See
 * `application/reviewDocumentEdits.ts` for the production emission site.
 */
import type { EventLike } from './eventLike.ts'
import { extractProposalId } from './eventLike.ts'
import { parseTime } from './time.ts'

export type ProposalEntry<A> = {
  readonly actor: A
  readonly occurredAtMs: number
}

/**
 * Build a `contentHash → entry` index for propose-events of `kind`,
 * filtered to actors satisfying `keepActor`. Events without a
 * `contentHash` are skipped (cannot be joined).
 */
export const indexProposalsByContentHash = <A extends string>(
  events: readonly EventLike[],
  kind: string,
  keepActor: (a: string) => a is A,
): Map<string, ProposalEntry<A>> => {
  const index = new Map<string, ProposalEntry<A>>()
  for (const e of events) {
    if (e.kind === kind && typeof e.contentHash === 'string' && keepActor(e.actor)) {
      index.set(e.contentHash, { actor: e.actor, occurredAtMs: parseTime(e.occurredAt) })
    }
  }
  return index
}

/**
 * Set of proposal ids resolved by any of `resolutionKinds`. Looks up
 * `payload.proposalId` on each event.
 */
export const resolvedProposalIds = (
  events: readonly EventLike[],
  resolutionKinds: ReadonlySet<string>,
): ReadonlySet<string> => {
  const out = new Set<string>()
  for (const e of events) {
    if (resolutionKinds.has(e.kind)) {
      const pid = extractProposalId(e.payload)
      if (pid !== undefined) {
        out.add(pid)
      }
    }
  }
  return out
}
