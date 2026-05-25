/**
 * L8 model-calibration AUTO step — bound effect for `host:l8-model-calibration`.
 *
 * Reads LLM_MODEL config, counts LlmCallCompleted events for that model over the
 * last 7 days in the EventStore, and if the count is below MIN_SAMPLES (3) issues
 * a canned prompt suite via LanguageModel.generateText to seed the ROI pipeline.
 *
 * No-op when LLM_MODEL is unset (empty default) — prevents miscounting against the
 * wrong model name when the operator hasn't configured an explicit model.
 *
 * Why LLM_MODEL config only (not listLmStudioModels):
 *   Multi-model probing requires per-call model selection, which the current
 *   single-model LanguageModel port doesn't support. TODO: expand when LlmRouter
 *   gains dynamic dispatch (follow-up slice).
 *
 * Wired in bind.ts under L8_MODEL_CALIBRATION_KEY, before L8_MODEL_ROI_KEY
 * in BOOT_WORKFLOWS ordering so the first ROI cycle has data.
 */
import { Clock, Config, DateTime, Effect, Option, Schema } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import type { L8ModelCalibrationRanPayload } from '../domain/events.ts'
import { EventKind, LlmCallCompletedPayload } from '../domain/events.ts'
import { llmCalibrationSuite } from '../domain/llmCalibrationSuite.ts'
import { bootstrapCorrelationId, bootstrapSessionId } from '../domain/ids.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'

export const L8_MODEL_CALIBRATION_KEY = 'host:l8-model-calibration' as const

const MIN_SAMPLES = 3
// Empty default → no-op when LLM_MODEL is unconfigured (avoids miscounting against 'local-model').
const LLM_MODEL = Config.string('LLM_MODEL').pipe(Config.withDefault(''))

const CALIBRATION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000 // matches ROI window

export const l8ModelCalibrationAutoStep: Effect.Effect<void, HostStepError, EventStore | LanguageModel.LanguageModel> =
  Effect.gen(function* () {
    // Config.withDefault handles missing-data errors; catch covers any validation path.
    const model = yield* LLM_MODEL.pipe(Effect.catch(() => Effect.succeed('')))
    if (model === '') {
      return
    } // unconfigured — calibration is a no-op

    const store = yield* EventStore
    const nowMs = yield* Clock.currentTimeMillis
    const since = new Date(nowMs - CALIBRATION_WINDOW_MS).toISOString()

    const events = yield* store
      .query({ kind: [EventKind.LlmCallCompleted], since })
      .pipe(Effect.mapError(e => new HostStepError({ detail: String(e.cause), key: L8_MODEL_CALIBRATION_KEY })))

    const callCount = events
      .flatMap(e => {
        const opt = Schema.decodeUnknownOption(LlmCallCompletedPayload)(e.payload)
        return Option.isSome(opt) ? [opt.value] : []
      })
      .filter(p => p.model === model).length

    const needsProbing = callCount < MIN_SAMPLES
    if (needsProbing) {
      const toRun = MIN_SAMPLES - callCount
      for (const prompt of llmCalibrationSuite.slice(0, toRun)) {
        yield* LanguageModel.generateText({ prompt }).pipe(
          Effect.mapError(
            () => new HostStepError({ detail: 'calibration probe failed', key: L8_MODEL_CALIBRATION_KEY }),
          ),
        )
      }
    }

    yield* store
      .append({
        actor: 'host',
        correlationId: bootstrapCorrelationId,
        kind: EventKind.L8ModelCalibrationRan,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          models: [{ callCount, model }],
          needsProbing: needsProbing ? [model] : [],
        } satisfies typeof L8ModelCalibrationRanPayload.Type,
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'untraced',
        tenantId: 'default',
      })
      .pipe(Effect.mapError(e => new HostStepError({ detail: String(e.cause), key: L8_MODEL_CALIBRATION_KEY })))
  })
