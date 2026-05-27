/**
 * Workflow-edit review — application functions (17.3 slice B, sibling of reviewDocumentEdits.ts).
 *
 * Same shape as the agent.md review queue (Phase 15.3) but applies to workflow
 * definitions: approve calls WorkflowStore.save (which bumps version + archives
 * the previous), reject emits WorkflowEditRejected (triggers L2.8 cooldown).
 *
 * L2.6 — Claude is the single promoter. Approve/Reject events carry actor='claude'.
 */
import { DateTime, Effect, Schema } from 'effect'
import { EventKind, WorkflowEditProposedPayload, WorkflowEditRejectedPayload } from '../domain/events.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import type { Workflow } from '../domain/workflow.ts'
import { WorkflowSchema } from '../domain/workflow.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import type { StoredEvent } from '../ports/driven/EventStore.ts'
import { WorkflowStore } from '../ports/driven/WorkflowStore.ts'

// Codec for decoding `definition` (JSON string) back to a Workflow in one step.
// Hoisted to module level so the codec is built once, not per-approval.
const WorkflowJsonString = Schema.fromJsonString(WorkflowSchema)

// Converts a JSON-decoded WorkflowSchema.Type to the runtime Workflow interface.
// Alfred-proposed workflows cannot carry Brief<Tool.Any[]> facets (no DSL access),
// so the JSON-schema facet field (BriefRef + ToolName[]) is dropped in conversion.
const toRuntimeWorkflow = (w: typeof WorkflowSchema.Type, updatedAt: string, version: number): Workflow => ({
  authoredBy: w.authoredBy,
  createdAt: w.createdAt,
  id: w.id,
  name: w.name,
  steps: w.steps.map(s => ({
    dependsOn: s.dependsOn,
    id: s.id,
    name: s.name,
    type: s.type,
    ...(s.clues !== undefined ? { clues: s.clues } : {}),
    ...(s.command !== undefined ? { command: s.command } : {}),
    ...(s.judgeActor !== undefined ? { judgeActor: s.judgeActor } : {}),
    ...(s.promptTemplate !== undefined ? { promptTemplate: s.promptTemplate } : {}),
  })),
  trigger: w.trigger,
  updatedAt,
  version,
})

const findProposedWorkflowEdit = (all: readonly StoredEvent[], proposalId: string): StoredEvent | undefined =>
  all.find(e => e.kind === EventKind.WorkflowEditProposed && e.contentHash === proposalId)

/** Lists WorkflowEditProposed events that have not yet been approved or rejected. */
export const listPendingWorkflowEdits: Effect.Effect<readonly StoredEvent[], never, EventStore> = Effect.gen(
  function* () {
    const store = yield* EventStore
    const all = yield* store.query({}).pipe(Effect.orDie)
    const decided = new Set<string>()
    for (const e of all) {
      if (e.kind === EventKind.WorkflowEditRejected || e.kind === EventKind.WorkflowEditApproved) {
        const payload = e.payload as { proposalId?: string }
        if (payload.proposalId !== undefined) {
          decided.add(payload.proposalId)
        }
      }
    }
    return all.filter(e => e.kind === EventKind.WorkflowEditProposed && !decided.has(e.contentHash))
  },
).pipe(Effect.withSpan('ReviewWorkflowEdits.list'))

/**
 * Approve a WorkflowEditProposed: persist the new definition via WorkflowStore.save
 * (which bumps version + runs validateWorkflow again as a defence-in-depth check),
 * then emit WorkflowEditApproved carrying the new version.
 *
 * Returns the new version number on success; dies if the proposal cannot be found
 * or the embedded definition fails to decode (those are admin-only call paths —
 * a malformed proposal here is a programmer/data-corruption bug, not a user error).
 */
export const approveWorkflowEdit = Effect.fn('ReviewWorkflowEdits.approve')(function* (proposalId: string) {
  const store = yield* EventStore
  const workflowStore = yield* WorkflowStore
  const tenantId = yield* CurrentTenantId
  const all = yield* store.query({}).pipe(Effect.orDie)

  const proposal = findProposedWorkflowEdit(all, proposalId)
  if (proposal === undefined) {
    return yield* Effect.die(`workflow-edit proposal not found: ${proposalId}`)
  }
  const proposalPayload = yield* Schema.decodeUnknownEffect(WorkflowEditProposedPayload)(proposal.payload).pipe(
    Effect.orDie,
  )

  // The embedded `definition` is a JSON-stringified Workflow. WorkflowJsonString (module-level
  // codec) decodes JSON + schema in one step — keeps JSON.parse out of Effect code per the
  // preferSchemaOverJson rule, and catches schema drift between propose and approve.
  const decoded = yield* Schema.decodeEffect(WorkflowJsonString)(proposalPayload.definition).pipe(Effect.orDie)

  // Defence-in-depth: the payload-level workflowId and the embedded definition.id MUST match.
  // The proposal schema doesn't enforce equality so this guards against a malformed proposal
  // sneaking through (or a future change to the schema that loses the constraint).
  if (decoded.id !== proposalPayload.workflowId) {
    return yield* Effect.die(
      `workflow-edit proposal ${proposalId} has mismatched ids: payload.workflowId='${proposalPayload.workflowId}' vs definition.id='${decoded.id}'`,
    )
  }

  // Bump version off the current (not the proposal — handles the case where another edit
  // landed between propose and approve). updatedAt is set to now.
  const currentOpt = yield* workflowStore.get(proposalPayload.workflowId).pipe(Effect.orDie)
  const previousVersion = currentOpt._tag === 'Some' ? currentOpt.value.version : 0
  const nowIso = DateTime.formatIso(yield* DateTime.now)
  const newDefinition = toRuntimeWorkflow(decoded, nowIso, previousVersion + 1)

  const saved = yield* workflowStore.save(newDefinition).pipe(Effect.orDie)

  yield* store
    .append({
      actor: 'claude',
      correlationId: proposal.correlationId,
      kind: EventKind.WorkflowEditApproved,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { newVersion: saved.version, proposalId, workflowId: proposalPayload.workflowId },
      schemaV: 1,
      sessionId: proposal.sessionId,
      storyRef: 'S17',
      tenantId,
    })
    .pipe(Effect.orDie)

  return { newVersion: saved.version, workflowId: proposalPayload.workflowId }
})

/** Reject a WorkflowEditProposed: emit WorkflowEditRejected (triggers L2.8 cooldown). */
export const rejectWorkflowEdit = Effect.fn('ReviewWorkflowEdits.reject')(function* (
  proposalId: string,
  reason: string,
) {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId
  const all = yield* store.query({}).pipe(Effect.orDie)

  const proposal = findProposedWorkflowEdit(all, proposalId)
  if (proposal === undefined) {
    return yield* Effect.die(`workflow-edit proposal not found: ${proposalId}`)
  }

  const payload = { proposalId, reason }
  yield* Schema.decodeUnknownEffect(WorkflowEditRejectedPayload)(payload).pipe(Effect.orDie)

  yield* store
    .append({
      actor: 'claude',
      correlationId: proposal.correlationId,
      kind: EventKind.WorkflowEditRejected,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload,
      schemaV: 1,
      sessionId: proposal.sessionId,
      storyRef: 'S17',
      tenantId,
    })
    .pipe(Effect.orDie)
})
