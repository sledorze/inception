/**
 * Alfred's workflow authoring path (17.3 slice B, S4-Phase-15.3 sibling).
 *
 * Mirrors `proposeWorkingMethodEdit` for the workflow primitive:
 *   - Validates the new definition via the pure `validateWorkflow` invariant.
 *   - Enforces L2.8 cooldown on (workflowId, actor) — Alfred-rejected proposals
 *     queue for 24 h before the same actor can re-propose on the same workflow.
 *   - Emits `WorkflowEditProposed` whose contentHash IS the proposalId, used by
 *     the review pipeline to look up the original on approve/reject.
 *
 * Tool wiring (Alfred's `propose-workflow-edit` PolicyGate permission) lands in slice C.
 */
import { DateTime, Effect, Schema } from 'effect'
import { EventKind, WorkflowEditProposedPayload } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentSessionActor, CurrentTenantId } from '../domain/tracing.ts'
import { WorkflowSchema, validateWorkflow } from '../domain/workflow.ts'
import { WORKING_METHOD_COOLDOWN_MS } from '../domain/workingMethodPolicy.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { WorkflowStore } from '../ports/driven/WorkflowStore.ts'

// Codec for the `definition` field: encode/decode Workflow <-> JSON-string in one step.
// Hoisted to module level so the codec is built once, not per-invocation.
const WorkflowJsonString = Schema.fromJsonString(WorkflowSchema)

export interface ProposeWorkflowEditInput {
  readonly evidenceCorrelationIds: readonly string[]
  readonly rationale: string
  readonly workflow: typeof WorkflowSchema.Type
}

export interface ProposeWorkflowEditFailure {
  readonly message: string
}

export const proposeWorkflowEdit = Effect.fn('Application.proposeWorkflowEdit')(function* (
  input: ProposeWorkflowEditInput,
) {
  // 1 — validate the new definition with the same invariant WorkflowStore.save enforces.
  //     Fail-fast so Alfred sees the rejection at propose time, not approve time.
  const validationError = validateWorkflow(input.workflow)
  if (validationError !== null) {
    return yield* Effect.fail<ProposeWorkflowEditFailure>({
      message: `workflow invariant violated: ${validationError}`,
    })
  }

  // 2 — evidence requirement (mirrors proposeWorkingMethodEdit).
  if (input.evidenceCorrelationIds.length === 0) {
    return yield* Effect.fail<ProposeWorkflowEditFailure>({
      message: 'at least one evidenceCorrelationId is required to ground the rationale',
    })
  }

  // 3 — workflow must already exist (we propose edits, not creates — creation flow lands later).
  const workflowStore = yield* WorkflowStore
  const existing = yield* workflowStore.get(input.workflow.id).pipe(Effect.orDie)
  if (existing._tag === 'None') {
    return yield* Effect.fail<ProposeWorkflowEditFailure>({
      message: `workflow '${input.workflow.id}' not found — propose-workflow-edit edits existing workflows only`,
    })
  }

  const store = yield* EventStore
  const sessionActor = yield* CurrentSessionActor
  const allEvents = yield* store.query({}).pipe(Effect.orDie)

  // 4 — L2.8 cooldown on (workflowId, actor).
  const nowMs = DateTime.toEpochMillis(yield* DateTime.now)
  const recentRejection = allEvents.find(e => {
    if (e.kind !== EventKind.WorkflowEditRejected) {
      return false
    }
    const rejectedPayload = e.payload as { proposalId?: string }
    const proposalEvent = allEvents.find(
      pe => pe.kind === EventKind.WorkflowEditProposed && pe.contentHash === rejectedPayload.proposalId,
    )
    if (proposalEvent === undefined) {
      return false
    }
    const proposalPayload = proposalEvent.payload as { workflowId?: string }
    return (
      proposalPayload.workflowId === input.workflow.id &&
      proposalEvent.actor === sessionActor &&
      nowMs - DateTime.toEpochMillis(DateTime.makeUnsafe(e.occurredAt)) < WORKING_METHOD_COOLDOWN_MS
    )
  })
  if (recentRejection !== undefined) {
    return yield* Effect.fail<ProposeWorkflowEditFailure>({
      message: `L2.8 cooldown active: workflow '${input.workflow.id}' was rejected within the last 24 hours`,
    })
  }

  // 5 — emit the proposal. contentHash is the proposalId used downstream.
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  // Encode the Workflow to its JSON-string representation via the Schema codec —
  // catches schema drift here (rather than at approve time) and keeps JSON.stringify
  // out of Effect code per the preferSchemaOverJson rule.
  const definition = yield* Schema.encodeEffect(WorkflowJsonString)(input.workflow).pipe(Effect.orDie)
  const payload = {
    definition,
    evidenceCorrelationIds: input.evidenceCorrelationIds,
    rationale: input.rationale,
    workflowId: input.workflow.id,
  }
  yield* Schema.decodeUnknownEffect(WorkflowEditProposedPayload)(payload).pipe(Effect.orDie)

  const stored = yield* store
    .append({
      actor: sessionActor,
      correlationId,
      kind: EventKind.WorkflowEditProposed,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload,
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S17',
      tenantId,
    })
    .pipe(Effect.orDie)

  return { proposalId: stored.contentHash }
})
