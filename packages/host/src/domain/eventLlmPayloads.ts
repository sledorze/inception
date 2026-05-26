/**
 * LLM telemetry + ROI payload schemas (17.7) — extracted from events.ts (P85).
 */
import { Schema } from 'effect'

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

// 17.7: emitted when a response includes reasoning_content; stores full text.
export const LlmReasoningCapturedPayload = Schema.Struct({
  model: Schema.String,
  reasoningText: Schema.String,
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
