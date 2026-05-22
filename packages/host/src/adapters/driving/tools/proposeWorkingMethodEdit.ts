import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentSessionActor, CurrentTenantId } from '../../../domain/tracing.ts'
import {
  WORKING_METHOD_COOLDOWN_MS,
  WorkingMethodAllowedPath,
  checkWorkingMethodEditPolicy,
} from '../../../domain/workingMethodPolicy.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const ProposeWorkingMethodEditTool = Tool.make('propose-working-method-edit', {
  description:
    'Proposes a full-replacement edit to a working-method document (currently only agent.md). ' +
    'The edit is queued for Claude review — it does not take effect immediately. ' +
    'Requires at least one evidenceCorrelationId grounding the rationale. ' +
    'Rejected proposals enter a 24-hour cooldown per document (L2.8).',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({
    content: Schema.String,
    docPath: Schema.String,
    evidenceCorrelationIds: Schema.Array(Schema.String),
    rationale: Schema.String,
  }),
  success: Schema.Struct({ proposalId: Schema.String }),
})

export const makeProposeWorkingMethodEditHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'store' | 'workspace' | 'emitCorroborator'>,
) =>
  Effect.fn('GeorgesToolkit.proposeWorkingMethodEdit')(function* ({
    content,
    docPath,
    evidenceCorrelationIds,
    rationale,
  }: {
    content: string
    docPath: string
    evidenceCorrelationIds: readonly string[]
    rationale: string
  }) {
    yield* deps.checkPolicy('propose-working-method-edit')

    // Type-level whitelist: reject any docPath not in the domain-declared allowed set (AL.3 structural).
    const allowedPath = yield* Schema.decodeUnknownEffect(WorkingMethodAllowedPath)(docPath).pipe(
      Effect.mapError(() => ({ message: `'${docPath}' is not an allowed working-method document` })),
    )

    // L2.8: check cooldown — block re-proposal within 24 h of a rejection on the same
    // (docPath, actor) pair. Cooldowns are per-actor so Alfred and Georges are independent.
    const sessionActor = yield* CurrentSessionActor
    const allEvents = yield* deps.store.query({}).pipe(Effect.orDie)
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now)
    const recentRejection = allEvents.find(e => {
      if (e.kind !== EventKind.WorkingMethodEditRejected) {
        return false
      }
      const p = e.payload as { proposalId?: string }
      // We need the original proposal's docPath and actor — find the proposal by contentHash.
      const proposalEvent = allEvents.find(
        pe => pe.kind === EventKind.WorkingMethodEditProposed && pe.contentHash === p.proposalId,
      )
      if (proposalEvent === undefined) {
        return false
      }
      const proposalPayload = proposalEvent.payload as { docPath?: string }
      return (
        proposalPayload.docPath === allowedPath &&
        proposalEvent.actor === sessionActor &&
        nowMs - DateTime.toEpochMillis(DateTime.makeUnsafe(e.occurredAt)) < WORKING_METHOD_COOLDOWN_MS
      )
    })
    if (recentRejection !== undefined) {
      return yield* Effect.fail({
        message: `L2.8 cooldown active: '${allowedPath}' was rejected within the last 24 hours`,
      })
    }

    // Evidence requirement: at least one correlationId must be cited.
    if (evidenceCorrelationIds.length === 0) {
      return yield* Effect.fail({
        message: 'at least one evidenceCorrelationId is required to ground the rationale',
      })
    }

    // Safety policy gate: structural keyword guard (domain pure function).
    const currentContent = yield* deps.workspace
      .read(allowedPath)
      .pipe(Effect.mapError(e => ({ message: `could not read current ${allowedPath}: ${String(e.cause)}` })))
    const policyViolation = checkWorkingMethodEditPolicy(currentContent, content)
    if (policyViolation !== null) {
      return yield* Effect.fail({ message: policyViolation })
    }

    // Emit the proposal event (queued for Claude review — does not modify the file yet).
    const correlationId = yield* CurrentCorrelationId
    const tenantId = yield* CurrentTenantId
    const stored = yield* deps.store
      .append({
        actor: sessionActor, // 'georges' by default; 'alfred' when called from Alfred's daemon
        correlationId,
        kind: EventKind.WorkingMethodEditProposed,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { content, docPath: allowedPath, evidenceCorrelationIds, rationale },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'S4',
        tenantId,
      })
      .pipe(Effect.orDie)
    yield* deps.emitCorroborator('propose-working-method-edit', { docPath: allowedPath })
    return { proposalId: stored.contentHash }
  })
