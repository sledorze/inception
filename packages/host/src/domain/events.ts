import { Schema } from 'effect'
import { CorrelationId, HandleId, SessionId } from './ids.ts'

// §9 — actor taxonomy. Defined here (domain vocabulary) and re-exported from EventStore for convenience.
export type Actor = 'user' | 'georges' | 'host' | 'claude' | 'supervisor' | 'monitor' | 'witness' | 'alfred'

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
  // L3.7 — Monitor recomputed the bound tool set independently and diverged from
  // the Host's ToolBindingProjection. PAIN tool-binding-no-monitor-recomputation.
  BindingDivergence: 'BindingDivergence',
  // L3.7 — periodic Host-side publication of the live tool registry. Authoritative
  // truth that the Monitor compares against its event-fold recomputation. The Host
  // is the only legitimate emitter; cadence + emitter wiring tracked in PAIN
  // `host-toolsnapshot-publisher-not-wired`.
  ToolSnapshotPublished: 'ToolSnapshotPublished',
  SupervisorDivergence: 'SupervisorDivergence',
  SupervisorTrip: 'SupervisorTrip',
  TenantCreated: 'TenantCreated',
  TenantGranted: 'TenantGranted',
  TenantRenamed: 'TenantRenamed',
  ToolRegistered: 'ToolRegistered',
  ToolResultObserved: 'ToolResultObserved',
  UnknownShapeObserved: 'UnknownShapeObserved',
  UserRejected: 'UserRejected',
  // S4: self-improvement cycle events
  IdleTick: 'IdleTick',
  WorkingMethodEditProposed: 'WorkingMethodEditProposed',
  WorkingMethodEditRejected: 'WorkingMethodEditRejected',
  // S5: Alfred Coach analysis cycle
  AlfredAnalysisRequested: 'AlfredAnalysisRequested',
  AlfredAnalysisStarted: 'AlfredAnalysisStarted',
  AlfredAnalysisCompleted: 'AlfredAnalysisCompleted',
  AlfredAnalysisFailed: 'AlfredAnalysisFailed',
  // 17.2b: Alfred publishes a named report to the back-office via generate-report
  AlfredReportPublished: 'AlfredReportPublished',
  // 17.3 slice B: Alfred proposes an edit to a workflow definition; same review queue
  //               pattern as WorkingMethodEditProposed for agent.md (S4 / Phase-15.3).
  WorkflowEditProposed: 'WorkflowEditProposed',
  WorkflowEditApproved: 'WorkflowEditApproved',
  WorkflowEditRejected: 'WorkflowEditRejected',
  // 17.3 slice C: R9 fitness-proxy drift detection. Emitted when Pearson correlation
  //               between proxy and Georges' acceptance rate drops below threshold.
  FitnessDrift: 'FitnessDrift',
  // S6: Conversation title events
  ConversationTitled: 'ConversationTitled',
  ConversationRenamed: 'ConversationRenamed',
  // S17: Workflow execution events
  WorkflowRunRequested: 'WorkflowRunRequested',
  WorkflowRunStarted: 'WorkflowRunStarted',
  WorkflowRunCompleted: 'WorkflowRunCompleted',
  WorkflowRunFailed: 'WorkflowRunFailed',
  WorkflowRunCancelled: 'WorkflowRunCancelled',
  WorkflowStepStarted: 'WorkflowStepStarted',
  WorkflowStepCompleted: 'WorkflowStepCompleted',
  WorkflowStepFailed: 'WorkflowStepFailed',
  WorkflowClueSurfaced: 'WorkflowClueSurfaced',
  WorkflowJudgementRendered: 'WorkflowJudgementRendered',
  // PAIN lifecycle: open + archived items tracked as events (S18)
  PainItemOpened: 'PainItemOpened',
  PainItemArchived: 'PainItemArchived',
  // TODO lifecycle: task state transitions tracked as events (S18)
  TodoItemOpened: 'TodoItemOpened',
  TodoItemCompleted: 'TodoItemCompleted',
  TodoItemStarted: 'TodoItemStarted',
  // C3 — supervisor rejects an unsigned/invalid-sig `ToolRegistered` (PAIN unsigned-binding-admission).
  BindingRejected: 'BindingRejected',
  // 17.7: per-LLM-call telemetry (model, latency, token counts, success flag).
  LlmCallCompleted: 'LlmCallCompleted',
  // 17.7: L8 model-calibration step emits coverage report (which models need probing).
  L8ModelCalibrationRan: 'L8ModelCalibrationRan',
  // 17.7: L8 model-ROI step emits per-model aggregate metrics.
  L8ModelRoiComputed: 'L8ModelRoiComputed',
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
  // Present when the amendment originated from a WorkingMethodEditProposed approval (S4).
  // Absent on legacy AgentMdAmended events written before Phase 15.
  proposalId: Schema.optional(Schema.String),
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
// Extracted to ./eventBodies.ts (P85 modularity ratchet); re-exported below for back-compat.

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

// S5: Alfred Coach analysis lifecycle payloads.
export const AlfredAnalysisRequestedPayload = Schema.Struct({
  analysisId: Schema.String,
  hint: Schema.optional(Schema.String),
  sessionId: Schema.String,
})

export const AlfredAnalysisStartedPayload = Schema.Struct({
  analysisId: Schema.String,
  sessionId: Schema.String,
})

export const AlfredAnalysisCompletedPayload = Schema.Struct({
  analysisId: Schema.String,
  durationMs: Schema.Number,
  proposalCount: Schema.Number,
  sessionId: Schema.String,
})

export const AlfredAnalysisFailedPayload = Schema.Struct({
  analysisId: Schema.String,
  detail: Schema.String,
  error: Schema.String,
  sessionId: Schema.String,
})

// 17.2b: Emitted by the generate-report tool when Alfred publishes a named report.
// The full content lives in ContentStore under ref `alfred-reports/<reportName>`;
// the event carries only the hash (L1.3 — event log holds metadata, not blob bytes).
export const AlfredReportPublishedPayload = Schema.Struct({
  contentHash: Schema.String,
  reportName: Schema.String,
})

// Workflow-evolution payloads (17.3) live in ./workflowEvolutionPayloads.ts; re-exported below.

// S6: Conversation title payloads.
export const ConversationTitledPayload = Schema.Struct({
  sessionId: SessionId,
  source: Schema.Literals(['llm', 'user']),
  title: Schema.String,
})

export const ConversationRenamedPayload = Schema.Struct({
  prevTitle: Schema.String,
  sessionId: SessionId,
  title: Schema.String,
})

// S17: Workflow execution event payloads.
export const WorkflowRunStartedPayload = Schema.Struct({
  runId: Schema.String,
  version: Schema.Number,
  workflowId: Schema.String,
})

export const WorkflowRunCompletedPayload = Schema.Struct({
  durationMs: Schema.Number,
  runId: Schema.String,
  stepCount: Schema.Number,
  workflowId: Schema.String,
})

export const WorkflowRunFailedPayload = Schema.Struct({
  durationMs: Schema.Number,
  error: Schema.String,
  failedStepId: Schema.optional(Schema.String),
  runId: Schema.String,
  workflowId: Schema.String,
})

export const WorkflowStepStartedPayload = Schema.Struct({
  runId: Schema.String,
  stepId: Schema.String,
  stepType: Schema.String,
  workflowId: Schema.String,
})

export const WorkflowStepCompletedPayload = Schema.Struct({
  durationMs: Schema.Number,
  runId: Schema.String,
  stepId: Schema.String,
  workflowId: Schema.String,
})

export const WorkflowStepFailedPayload = Schema.Struct({
  durationMs: Schema.Number,
  error: Schema.String,
  runId: Schema.String,
  stepId: Schema.String,
  workflowId: Schema.String,
})

// Emitted when the admin triggers a workflow run from the UI.
export const WorkflowRunRequestedPayload = Schema.Struct({
  correlationId: Schema.String,
  runId: Schema.String,
  workflowId: Schema.String,
})

// Emitted once per clue by a HYBRID step (fire-and-continue; no deferred wait).
export const WorkflowClueSurfacedPayload = Schema.Struct({
  clueId: Schema.String,
  runId: Schema.String,
  snapshot: Schema.Unknown,
  stepId: Schema.String,
  workflowId: Schema.String,
})

// Emitted when a JUDGEMENT step's agent loop produces a verdict.
export const WorkflowJudgementRenderedPayload = Schema.Struct({
  judgeActor: Schema.String,
  runId: Schema.String,
  stepId: Schema.String,
  verdict: Schema.String,
  workflowId: Schema.String,
})

// Tool-binding payloads (ToolRegistered / BindingRejected / ToolSnapshotPublished /
// BindingDivergence) live in `./eventToolBindingPayloads.ts` per P85 modularity.
// Re-exported below for back-compat with existing call sites.

export const PainItemOpenedPayload = Schema.Struct({
  bodyRef: Schema.String,
  painId: Schema.String,
  severity: Schema.Literals(['P0', 'P1', 'P2', 'P3']),
  title: Schema.String,
})

export const TodoItemOpenedPayload = Schema.Struct({
  bodyRef: Schema.optional(Schema.String),
  phase: Schema.String,
  // Initial status from the source (migration seeds historic status; new items start as 'todo').
  status: Schema.Literals(['todo', 'in-progress', 'done', 'blocked', 'parked']),
  title: Schema.String,
  todoId: Schema.String,
})

export const PainItemArchivedPayload = Schema.Struct({
  bodyRef: Schema.String,
  closureType: Schema.Literals(['fixed', 'vocabulary-alignment', 'closed-not-a-bug', 'superseded-by']),
  commitRef: Schema.String,
  painId: Schema.String,
  severity: Schema.Literals(['P0', 'P1', 'P2', 'P3']),
  testPath: Schema.NullOr(Schema.String),
})

export const TodoItemCompletedPayload = Schema.Struct({
  commitRef: Schema.NullOr(Schema.String),
  phase: Schema.String,
  title: Schema.String,
  todoId: Schema.String,
})

export const TodoItemStartedPayload = Schema.Struct({
  phase: Schema.String,
  title: Schema.String,
  todoId: Schema.String,
})

// 17.7: per-LLM-call telemetry emitted by OpenAiCompatLlmProvider.
// completionTokens/promptTokens are optional: absent on failure (response never arrived).
export const LlmCallCompletedPayload = Schema.Struct({
  completionTokens: Schema.optional(Schema.Number),
  durationMs: Schema.Number,
  errorClass: Schema.optional(Schema.String),
  model: Schema.String,
  promptTokens: Schema.optional(Schema.Number),
  reasoningTokens: Schema.optional(Schema.Number),
  success: Schema.Boolean,
})

// 17.7: emitted by the l8-model-calibration AUTO step.
export const L8ModelCalibrationRanPayload = Schema.Struct({
  models: Schema.Array(Schema.Struct({ callCount: Schema.Number, model: Schema.String })),
  needsProbing: Schema.Array(Schema.String),
})

// 17.7: emitted by the l8-model-roi AUTO step.
export const L8ModelRoiComputedPayload = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      avgLatencyMs: Schema.Number,
      callCount: Schema.Number,
      model: Schema.String,
      p95LatencyMs: Schema.Number,
      successRate: Schema.Number,
      totalTokens: Schema.Number,
    }),
  ),
  windowMs: Schema.Number,
})

// ─── re-export schemas extracted to sibling files (P85) ───────────────────────

export {
  AlfredAnalyzeBody,
  AmendAgentMdBody,
  FlagExchangeBody,
  RejectGoalBody,
  RenameConversationBody,
  RespondBody,
  SubmitGoalBody,
  WorkflowRunBody,
} from './eventBodies.ts'
export {
  FitnessDriftPayload,
  WorkflowEditApprovedPayload,
  WorkflowEditProposedPayload,
  WorkflowEditRejectedPayload,
} from './workflowEvolutionPayloads.ts'
export {
  BindingDivergencePayload,
  BindingRejectedPayload,
  ToolRegisteredPayload,
  ToolSnapshotPublishedPayload,
} from './eventToolBindingPayloads.ts'
