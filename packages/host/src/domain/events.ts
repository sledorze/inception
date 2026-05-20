import { Schema } from 'effect'
import { CorrelationId, HandleId, SessionId } from './ids.ts'

// Canonical event kind strings for the EventStore (§9).
// All `store.append({ kind: ... })` and `e.kind === ...` comparisons must use
// these constants so renaming a kind is one change, not a grep hunt.
export const EventKind = {
  // L0.3: emitted on every successful login; payload = {subject, role} — NO token/password.
  Authenticated: 'Authenticated',
  AgentMdAmended: 'AgentMdAmended',
  CapabilityProposed: 'CapabilityProposed',
  CapabilityRejected: 'CapabilityRejected',
  ClarifyAnswered: 'ClarifyAnswered',
  ClarifyRequested: 'ClarifyRequested',
  ExchangeFlagged: 'ExchangeFlagged',
  GoalCompleted: 'GoalCompleted',
  GoalFailed: 'GoalFailed',
  GoalSubmitted: 'GoalSubmitted',
  HandleExhausted: 'HandleExhausted',
  Promoted: 'Promoted',
  QuarantineReleased: 'QuarantineReleased',
  RejectionPatternCandidate: 'RejectionPatternCandidate',
  RoleSwitched: 'RoleSwitched',
  SandboxEscapeAttempt: 'SandboxEscapeAttempt',
  ScriptExecuted: 'ScriptExecuted',
  SessionDeleted: 'SessionDeleted',
  SessionQuarantined: 'SessionQuarantined',
  SupervisorDivergence: 'SupervisorDivergence',
  SupervisorTrip: 'SupervisorTrip',
  TenantCreated: 'TenantCreated',
  TenantGranted: 'TenantGranted',
  TenantRenamed: 'TenantRenamed',
  ToolResultObserved: 'ToolResultObserved',
  UnknownShapeObserved: 'UnknownShapeObserved',
  UserRejected: 'UserRejected',
  // S4: self-improvement cycle events
  IdleTick: 'IdleTick',
  WorkingMethodEditProposed: 'WorkingMethodEditProposed',
  WorkingMethodEditRejected: 'WorkingMethodEditRejected',
} as const

export type EventKindType = (typeof EventKind)[keyof typeof EventKind]

// ─── payload schemas ───────────────────────────────────────────────────────────
// Use Schema.decodeUnknown(XxxPayload)(event.payload).pipe(Effect.orDie) at
// every site that reads a stored event's payload field — never `as {…}` casts.

export const GoalFailedPayload = Schema.Struct({
  detail: Schema.String,
  error: Schema.String,
})

export const GoalSubmittedPayload = Schema.Struct({
  goal: Schema.String,
  handleId: HandleId,
})

export const GoalCompletedPayload = Schema.Struct({
  text: Schema.String,
})

export const ClarifyRequestedPayload = Schema.Struct({
  question: Schema.String,
})

export const ClarifyAnsweredPayload = Schema.Struct({
  answer: Schema.String,
  question: Schema.String,
})

export const CapabilityProposedPayload = Schema.Struct({
  code: Schema.String,
  description: Schema.String,
  name: Schema.String,
  scope: Schema.Array(Schema.String),
  tests: Schema.String,
})

export const DecisionPayload = Schema.Struct({
  notes: Schema.optional(Schema.String),
  proposalId: Schema.String,
})

export const AuthenticatedPayload = Schema.Struct({
  role: Schema.Literals(['admin', 'enduser']),
  subject: Schema.String,
})

export const ExchangeFlaggedPayload = Schema.Struct({
  correlationId: CorrelationId,
  note: Schema.String,
  severity: Schema.Literals(['observation', 'issue', 'blocker']),
})

export const AgentMdAmendedPayload = Schema.Struct({
  newHash: Schema.String,
  patternIds: Schema.optional(Schema.Array(Schema.String)),
  prevHash: Schema.String,
  rationale: Schema.String,
})

export const ScriptExecutedPayload = Schema.Struct({
  exitCode: Schema.Number,
  handleId: HandleId,
  role: Schema.String,
  script: Schema.String,
  summary: Schema.String.check(Schema.isMaxLength(512)),
})

export const SessionDeletedPayload = Schema.Struct({
  sessionId: SessionId,
})

export const TenantGrantedPayload = Schema.Struct({
  subject: Schema.String,
  tenantId: Schema.String,
})

// "Project" in the UI (see SPEC Appendix A).
export const TenantCreatedPayload = Schema.Struct({
  name: Schema.String,
  tenantId: Schema.String,
  // v optional on decode so pre-P60 historical events still parse.
  v: Schema.optional(Schema.Literal(1)),
})

export const TenantRenamedPayload = Schema.Struct({
  name: Schema.String,
  tenantId: Schema.String,
  v: Schema.optional(Schema.Literal(1)),
})

// ─── HTTP request body schemas ─────────────────────────────────────────────────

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

// S4: Georges-proposed working-method document edit (distinct from capability proposals).
export const WorkingMethodEditProposedPayload = Schema.Struct({
  // Full replacement content (not a diff — simpler and unambiguous for agent.md sized docs).
  content: Schema.String,
  // Constrained to WorkingMethodAllowedPath whitelist; validated at proposal time in GeorgesToolkit.
  docPath: Schema.String,
  evidenceCorrelationIds: Schema.Array(Schema.String),
  rationale: Schema.String,
})

export const WorkingMethodEditRejectedPayload = Schema.Struct({
  proposalId: Schema.String,
  reason: Schema.String,
})

// S4: emitted when the Host triggers an idle self-improvement cycle (L3.4).
export const IdleTickPayload = Schema.Struct({
  budget: Schema.Struct({ mutations: Schema.Number, tokens: Schema.Number }),
  sessionId: Schema.String,
})
