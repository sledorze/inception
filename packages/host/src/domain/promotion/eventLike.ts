/**
 * Minimal event shape consumed by the L5 lifecycle helpers. Carved out of
 * `StoredEvent` so the helpers are unit-testable from object literals
 * without dragging in the EventStore.
 */

export type EventLike = {
  readonly kind: string
  readonly actor: string
  readonly occurredAt: string
  readonly contentHash?: string
  readonly payload?: unknown
}

/**
 * Both `Promoted` / `CapabilityRejected` and `AgentMdAmended` /
 * `WorkingMethodEditRejected` carry the original proposal's identifier as
 * `payload.proposalId` (= the proposing event's `contentHash`). Used by
 * `correlate.ts` to chain resolutions back to their proposers.
 */
export const extractProposalId = (payload: unknown): string | undefined => {
  if (payload === null || typeof payload !== 'object') {
    return undefined
  }
  const p = payload as { readonly proposalId?: unknown }
  return typeof p.proposalId === 'string' ? p.proposalId : undefined
}
