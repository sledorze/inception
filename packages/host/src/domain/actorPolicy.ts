/**
 * Actor authority allowlist — who may emit which event kinds (§9 taxonomy).
 *
 * Structural isolation: each actor in the system has a declared set of event kinds
 * it is authorized to append. Enforcement is done by the PolicyEnforcedEventStore
 * decorator at the composition root, keeping the raw adapters pure.
 *
 * Per-tenant/project overrides: not yet supported — add a tenant-scoped policy
 * layer when the multi-tenant story matures (see §1 Actor table, §13).
 */
import { Schema } from 'effect'
import { EventKind } from './events.ts'
import type { Actor } from './events.ts'

export const ActorKindViolationTag = '@app/host/ActorKindViolation' as const
export class ActorKindViolation extends Schema.TaggedErrorClass<ActorKindViolation>()(ActorKindViolationTag, {
  actor: Schema.String,
  kind: Schema.String,
}) {}

// Authoritative allowlist — one entry per Actor, listing the EventKinds it may emit.
// Derived from application code audit; update here when adding new event kinds.
const ALLOWLIST: Readonly<Record<Actor, ReadonlySet<string>>> = {
  alfred: new Set([
    EventKind.AlfredAnalysisCompleted,
    EventKind.AlfredAnalysisFailed,
    EventKind.AlfredAnalysisRequested,
    EventKind.AlfredAnalysisStarted,
    EventKind.AlfredReportPublished,
    EventKind.PainItemOpened, // Alfred can file PAINs from JUDGEMENT verdicts
    EventKind.PainItemTagged,
    EventKind.PainItemUntagged,
    EventKind.PainTagDefined,
    EventKind.WorkflowEditProposed, // 17.3: Alfred authors workflows
    EventKind.WorkingMethodEditProposed, // alfred shares this with georges
  ]),
  claude: new Set([
    EventKind.AgentMdAmended,
    EventKind.CapabilityRejected,
    EventKind.ExchangeFlagged,
    EventKind.PainItemArchived,
    EventKind.PainItemOpened,
    EventKind.Promoted,
    EventKind.TodoItemCompleted,
    EventKind.TodoItemOpened,
    EventKind.TodoItemStarted,
    EventKind.WorkflowEditApproved, // 17.3: Claude is the single promoter (L2.6)
    EventKind.WorkflowEditRejected,
    EventKind.WorkingMethodEditRejected,
  ]),
  georges: new Set([
    EventKind.CapabilityProposed,
    EventKind.ClarifyRequested,
    EventKind.WorkingMethodEditProposed, // georges shares this with alfred
  ]),
  host: new Set([
    EventKind.Authenticated,
    EventKind.ConversationTitled,
    EventKind.GoalCompleted,
    EventKind.GoalFailed,
    EventKind.HandleExhausted,
    EventKind.IdleTick,
    EventKind.QuarantineReleased,
    EventKind.RejectionPatternCandidate,
    EventKind.RoleSwitched,
    EventKind.SandboxEscapeAttempt,
    EventKind.ScriptExecuted,
    EventKind.TenantCreated,
    EventKind.TenantGranted,
    EventKind.TenantRenamed,
    // Phase 18 live-tier seed. NOTE: when signed-binding admission lands (PAIN
    // `unsigned-binding-admission` / TODO 18.x), promotion authority shifts to
    // `claude` (L2.6 single promoter) and `host` should no longer self-emit.
    EventKind.ToolRegistered,
    EventKind.ToolResultObserved,
    EventKind.ToolSnapshotPublished,
    EventKind.UnknownShapeObserved,
    EventKind.LlmCallCompleted, // 17.7 telemetry
    EventKind.LlmReasoningCaptured, // reasoning text storage
    EventKind.L8ModelCalibrationRan, // 17.7 calibration probe
    EventKind.L8ModelRoiComputed, // 17.7 ROI aggregation
    EventKind.FitnessDrift, // 17.3 slice C: R9 drift signal emitted by the Host
    EventKind.WorkflowClueSurfaced,
    EventKind.WorkflowJudgementRendered,
    EventKind.WorkflowRunCancelled,
    EventKind.WorkflowRunCompleted,
    EventKind.WorkflowRunFailed,
    EventKind.WorkflowRunRequested,
    EventKind.WorkflowRunStarted,
    EventKind.WorkflowStepCompleted,
    EventKind.WorkflowStepFailed,
    EventKind.WorkflowStepStarted,
    EventKind.WorkflowStepAwaitingConnectivity,
  ]),
  monitor: new Set([EventKind.BindingDivergence, EventKind.SupervisorDivergence]),
  supervisor: new Set([EventKind.BindingRejected, EventKind.SessionQuarantined, EventKind.SupervisorTrip]),
  user: new Set([
    EventKind.ClarifyAnswered,
    EventKind.ConversationRenamed,
    EventKind.GoalSubmitted,
    EventKind.SessionDeleted,
    EventKind.UserRejected,
  ]),
  // witness: reserved for §5 Witness ceremony events (none defined yet)
  witness: new Set<string>([]),
}

/** Returns true if the actor is allowed to emit the given event kind. */
export function checkActorKind(actor: Actor, kind: string): boolean {
  return ALLOWLIST[actor]?.has(kind) ?? false
}

/** Returns the complete set of kinds the actor may emit. */
export function allowedKindsFor(actor: Actor): ReadonlySet<string> {
  return ALLOWLIST[actor] ?? new Set()
}
