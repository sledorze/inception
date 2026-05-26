// S17: Workflow execution event payload schemas (P85 split from events.ts).
// Re-exported from events.ts for back-compat with existing call sites.
import { Schema } from 'effect'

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

// Emitted when a step has been in-flight beyond STEP_AWAITING_THRESHOLD_MS.
// STM blocks the local fiber; this Event projects that block to distributed observers.
export const WorkflowStepAwaitingConnectivityPayload = Schema.Struct({
  elapsedMs: Schema.Number,
  runId: Schema.String,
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
