/**
 * Working-method document edit review — application functions (S4, Phase 15.3).
 *
 * L2.8: After a rejection the cooldown is triggered by a WorkingMethodEditRejected event.
 * L2.6: Claude is the single promoter — approve/reject carry actor='claude'.
 * Provenance: decision events carry the proposalId (contentHash of the proposal).
 */
import { createHash } from 'node:crypto'
import { DateTime, Effect, Option, Schema } from 'effect'
import {
  AgentMdAmendedPayload,
  EventKind,
  WorkingMethodEditProposedPayload,
  WorkingMethodEditRejectedPayload,
} from '../domain/events.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import type { StoredEvent } from '../ports/driven/EventStore.ts'
import { WorkspaceMount } from '../ports/driven/WorkspaceMount.ts'

const findProposedDocEdit = (all: readonly StoredEvent[], proposalId: string): StoredEvent | undefined =>
  all.find(e => e.kind === EventKind.WorkingMethodEditProposed && e.contentHash === proposalId)

/** Returns WorkingMethodEditProposed events that have not yet been approved or rejected. */
export const listPendingDocumentEdits: Effect.Effect<readonly StoredEvent[], never, EventStore> = Effect.gen(
  function* () {
    const store = yield* EventStore
    const all = yield* store.query({}).pipe(Effect.orDie)
    const decided = new Set<string>()
    for (const e of all) {
      if (e.kind === EventKind.WorkingMethodEditRejected) {
        const decoded = yield* Schema.decodeUnknownEffect(WorkingMethodEditRejectedPayload)(e.payload).pipe(
          Effect.option,
        )
        if (Option.isSome(decoded)) {
          decided.add(decoded.value.proposalId)
        }
      } else if (e.kind === EventKind.AgentMdAmended) {
        const decoded = yield* Schema.decodeUnknownEffect(AgentMdAmendedPayload)(e.payload).pipe(Effect.option)
        if (Option.isSome(decoded) && decoded.value.proposalId !== undefined) {
          decided.add(decoded.value.proposalId)
        }
      }
    }
    return all.filter(e => e.kind === EventKind.WorkingMethodEditProposed && !decided.has(e.contentHash))
  },
).pipe(Effect.withSpan('ReviewDocumentEdits.list'))

/** Approve a WorkingMethodEditProposed: write new content to workspace, emit AgentMdAmended. */
export const approveDocumentEdit = Effect.fn('ReviewDocumentEdits.approve')(function* (proposalId: string) {
  const store = yield* EventStore
  const workspace = yield* WorkspaceMount
  const tenantId = yield* CurrentTenantId
  const all = yield* store.query({}).pipe(Effect.orDie)

  const proposal = findProposedDocEdit(all, proposalId)
  if (proposal === undefined) {
    return yield* Effect.die(`document edit proposal not found: ${proposalId}`)
  }
  const proposalPayload = yield* Schema.decodeUnknownEffect(WorkingMethodEditProposedPayload)(proposal.payload).pipe(
    Effect.orDie,
  )

  const prevContent = yield* workspace.read(proposalPayload.docPath).pipe(Effect.orDie)
  const prevHash = createHash('sha256').update(prevContent).digest('hex')
  const newHash = createHash('sha256').update(proposalPayload.content).digest('hex')

  yield* workspace.write(proposalPayload.docPath, proposalPayload.content).pipe(Effect.orDie)

  yield* store
    .append({
      actor: 'claude',
      correlationId: proposal.correlationId,
      kind: EventKind.AgentMdAmended,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { newHash, patternIds: [], prevHash, proposalId, rationale: proposalPayload.rationale },
      schemaV: 1,
      sessionId: proposal.sessionId,
      storyRef: 'S4',
      tenantId,
    })
    .pipe(Effect.orDie)

  return { newHash, prevHash }
})

/** Reject a WorkingMethodEditProposed: emit WorkingMethodEditRejected (triggers L2.8 cooldown). */
export const rejectDocumentEdit = Effect.fn('ReviewDocumentEdits.reject')(function* (
  proposalId: string,
  reason: string,
) {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId
  const all = yield* store.query({}).pipe(Effect.orDie)

  const proposal = findProposedDocEdit(all, proposalId)
  if (proposal === undefined) {
    return yield* Effect.die(`document edit proposal not found: ${proposalId}`)
  }

  yield* store
    .append({
      actor: 'claude',
      correlationId: proposal.correlationId,
      kind: EventKind.WorkingMethodEditRejected,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { proposalId, reason },
      schemaV: 1,
      sessionId: proposal.sessionId,
      storyRef: 'S4',
      tenantId,
    })
    .pipe(Effect.orDie)
})
