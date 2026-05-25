/**
 * L8 model-ROI AUTO step — bound effect for `host:l8-model-roi`.
 *
 * Queries LlmCallCompleted events over the last 7 days, groups by model,
 * computes avgLatencyMs, p95LatencyMs, successRate, totalTokens, callCount,
 * and emits a single L8ModelRoiComputed event.
 *
 * Emits vacuously (empty models array) when no LlmCallCompleted events exist.
 * Wired in bind.ts under L8_MODEL_ROI_KEY.
 */
import { Clock, DateTime, Effect, Option, Schema } from 'effect'
import { EventKind, LlmCallCompletedPayload } from '../domain/events.ts'
import { bootstrapCorrelationId, bootstrapSessionId } from '../domain/ids.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'
import { computeModelRoi } from './helpers/computeModelRoi.ts'

export const L8_MODEL_ROI_KEY = 'host:l8-model-roi' as const

const ROI_WINDOW_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export const l8ModelRoiAutoStep: Effect.Effect<void, HostStepError, EventStore> = Effect.gen(function* () {
  const store = yield* EventStore
  const nowMs = yield* Clock.currentTimeMillis
  const since = new Date(nowMs - ROI_WINDOW_MS).toISOString()

  const events = yield* store
    .query({ kind: [EventKind.LlmCallCompleted], since })
    .pipe(Effect.mapError(e => new HostStepError({ detail: String(e.cause), key: L8_MODEL_ROI_KEY })))

  const payloads = events.flatMap(e => {
    const opt = Schema.decodeUnknownOption(LlmCallCompletedPayload)(e.payload)
    return Option.isSome(opt) ? [opt.value] : []
  })

  const models = computeModelRoi(payloads)

  yield* store
    .append({
      actor: 'host',
      correlationId: bootstrapCorrelationId,
      kind: EventKind.L8ModelRoiComputed,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { models: [...models], windowMs: ROI_WINDOW_MS },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'untraced',
      tenantId: 'default',
    })
    .pipe(Effect.mapError(e => new HostStepError({ detail: String(e.cause), key: L8_MODEL_ROI_KEY })))
})
