/**
 * HTTP request body schemas for the Host's driving HTTP layer.
 *
 * Distinct from event-payload schemas (events.ts) by concern: these decode
 * inbound JSON from User/Claude HTTP calls, the payloads describe the
 * persisted event log. They lived together in events.ts until the modularity
 * ratchet (P85) flagged the combined file as over-threshold.
 *
 * Re-exported from events.ts for backwards compatibility with existing imports.
 */
import { Schema } from 'effect'
import { CorrelationId, HandleId, SessionId } from './ids.ts'

export const SubmitGoalBody = Schema.Struct({
  goal: Schema.String,
  handleId: HandleId,
  sessionId: Schema.optional(SessionId),
})

export const RejectGoalBody = Schema.Struct({
  reason: Schema.optional(Schema.String),
  sessionId: Schema.optional(SessionId),
})

export const RespondBody = Schema.Struct({
  answer: Schema.String,
  correlationId: CorrelationId,
})

export const FlagExchangeBody = Schema.Struct({
  note: Schema.String,
  severity: Schema.Literals(['observation', 'issue', 'blocker']),
})

export const AmendAgentMdBody = Schema.Struct({
  content: Schema.String,
  patternIds: Schema.optional(Schema.Array(Schema.String)),
  rationale: Schema.String,
})

// S5: Request body for POST /api/admin/alfred/analyze.
export const AlfredAnalyzeBody = Schema.Struct({
  hint: Schema.optional(Schema.String),
})

// S6: Request body for POST /api/sessions/:id/rename.
export const RenameConversationBody = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
})

// S17: Request body for POST /api/admin/workflows/:id/run.
export const WorkflowRunBody = Schema.Struct({
  correlationId: Schema.optional(Schema.String),
})
