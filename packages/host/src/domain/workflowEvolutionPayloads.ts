/**
 * Workflow-evolution event payload schemas (17.3, S17).
 *
 * Split out of events.ts (P85 modularity ratchet). Re-exported from events.ts
 * so existing importers don't need to change.
 *
 * Cohesion: every payload here describes a step in the Alfred-authored workflow
 * lifecycle — propose → approve|reject → fitness measurement → drift signal.
 */
import { Schema } from 'effect'

// Alfred proposes an edit to an existing workflow definition. `definition` is
// JSON.stringify(Workflow) to keep this payload schema stable across Workflow
// domain refactors. ProposalId == event.contentHash downstream.
export const WorkflowEditProposedPayload = Schema.Struct({
  definition: Schema.String,
  evidenceCorrelationIds: Schema.Array(Schema.String),
  rationale: Schema.String,
  workflowId: Schema.String,
})

// Claude approves a proposal; newVersion is the WorkflowVersion saved by WorkflowStore.save.
export const WorkflowEditApprovedPayload = Schema.Struct({
  newVersion: Schema.Number,
  proposalId: Schema.String,
  workflowId: Schema.String,
})

// Claude rejects a proposal; triggers L2.8 cooldown on (workflowId, actor).
export const WorkflowEditRejectedPayload = Schema.Struct({
  proposalId: Schema.String,
  reason: Schema.String,
})

// R9 drift signal. Host emits when |Pearson(proxy, georgesAcceptanceRate)| < threshold
// over the last sampleSize datapoints. Defaults (per SPEC R9): window 50, threshold 0.5.
export const FitnessDriftPayload = Schema.Struct({
  correlation: Schema.Number, // r in [-1, 1] that triggered the alert
  proxy: Schema.String, // e.g. 'successRate', 'latencyMs', 'costPerRun'
  sampleSize: Schema.Number,
  threshold: Schema.Number,
  workflowId: Schema.String,
})
