/**
 * LLM adapter: @effect/ai-openai-compat → LanguageModel (§13, L2.14).
 *
 * Wires OpenAiClient + FetchHttpClient into LanguageModel.LanguageModel.
 * Target: LMStudio (or any OpenAI-compatible endpoint) via LLM_BASE_URL env.
 *
 *   P7  — promote reasoning_content → content for blank-content messages.
 *   P10 — emit UnknownShapeObserved when a message fails LmMessage decode.
 *   P52 — rewrite the boot-time API URL to Settings.llmBaseUrl per request.
 *   17.7 — emit LlmCallCompleted + LlmReasoningCaptured via telemetry wrapper.
 *
 * HTTP middleware lives in helpers/llmInnerClientLayer.ts (P85 split).
 */
import type { Context } from 'effect'
import { Cause, Clock, Config, DateTime, Effect, Layer, Option, Redacted, Ref, Stream } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import type * as AiResponse from 'effect/unstable/ai/Response'
import type * as Tool from 'effect/unstable/ai/Tool'
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat'
import { FetchHttpClient } from 'effect/unstable/http'
import { makeInnerClientLayer } from './helpers/llmInnerClientLayer.ts'
import { EventKind } from '../../domain/events.ts'
import { untracedSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId } from '../../domain/tracing.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { LlmRouter } from '../../ports/driven/LlmRouter.ts'
import { Settings } from '../../ports/driven/Settings.ts'

const LLM_BASE_URL = Config.string('LLM_BASE_URL').pipe(Config.withDefault('http://172.15.8.149:1235/v1'))

// Extracts a short, groupable error class name from a Cause for the errorClass field.
// Prefers the `_tag` property (Schema.TaggedErrorClass), then constructor name, then 'FiberFailure'.
const extractErrorClass = (cause: Cause.Cause<unknown>): string =>
  Option.getOrElse(
    Option.map(Cause.findErrorOption(cause), e => {
      if (e !== null && typeof e === 'object') {
        const tag = (e as Record<string, unknown>)['_tag']
        if (typeof tag === 'string') {
          return tag
        }
        const name = (e as { constructor?: { name?: string } }).constructor?.name
        if (name !== undefined && name !== 'Object') {
          return name
        }
      }
      return 'unknown'
    }),
    () => 'FiberFailure',
  )

// 17.7: wraps all three LanguageModel methods to emit LlmCallCompleted on every call.
// Effect-native: uses Clock for timing, CurrentCorrelationId for attribution, EventStore for persistence.
// Wraps generateText + generateObject (Effect-based) and streamText (Stream-based).
// generateText/generateObject accept `options as any` to bypass the multi-overload signature — same
// pattern used internally in the Effect LanguageModel source (see vendor LanguageModel.ts:1585).
const makeTelemetryLayer = (
  model: string,
  eventStore: Context.Service.Shape<typeof EventStore>,
): Layer.Layer<LanguageModel.LanguageModel, never, LanguageModel.LanguageModel> =>
  Layer.effect(
    LanguageModel.LanguageModel,
    Effect.gen(function* () {
      const inner = yield* LanguageModel.LanguageModel

      const wrapEffect = <A extends { readonly usage: AiResponse.Usage }, E, R>(
        callEffect: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E, R> =>
        Effect.gen(function* () {
          const startMs = yield* Clock.currentTimeMillis
          const correlationId = yield* CurrentCorrelationId
          const response = yield* callEffect.pipe(
            Effect.tapCause(cause =>
              Cause.hasInterruptsOnly(cause) ?
                Effect.void
              : Effect.gen(function* () {
                  const endMs = yield* Clock.currentTimeMillis
                  yield* eventStore
                    .append({
                      actor: 'host',
                      correlationId,
                      kind: EventKind.LlmCallCompleted,
                      occurredAt: DateTime.formatIso(yield* DateTime.now),
                      payload: {
                        durationMs: endMs - startMs,
                        errorClass: extractErrorClass(cause),
                        model,
                        success: false,
                      },
                      schemaV: 1,
                      sessionId: untracedSessionId,
                      storyRef: 'untraced',
                      tenantId: 'default',
                    })
                    .pipe(Effect.orDie)
                }),
            ),
          )
          const endMs = yield* Clock.currentTimeMillis
          const { usage } = response
          yield* eventStore
            .append({
              actor: 'host',
              correlationId,
              kind: EventKind.LlmCallCompleted,
              occurredAt: DateTime.formatIso(yield* DateTime.now),
              payload: {
                completionTokens: usage.outputTokens.total,
                durationMs: endMs - startMs,
                model,
                promptTokens: usage.inputTokens.total,
                ...(usage.outputTokens.reasoning !== undefined ?
                  { reasoningTokens: usage.outputTokens.reasoning }
                : {}),
                success: true,
              },
              schemaV: 1,
              sessionId: untracedSessionId,
              storyRef: 'untraced',
              tenantId: 'default',
            })
            .pipe(Effect.orDie)
          return response
        })

      return LanguageModel.LanguageModel.of({
        generateObject: ((options: unknown) =>
          wrapEffect(
            // @effect-diagnostics-next-line anyUnknownInErrorContext:off
            (
              inner.generateObject as (
                o: unknown,
              ) => Effect.Effect<LanguageModel.GenerateTextResponse<Record<string, Tool.Any>>, unknown, unknown>
            )(options),
          )) as LanguageModel.Service['generateObject'],

        generateText: ((options: unknown) =>
          wrapEffect(
            // @effect-diagnostics-next-line anyUnknownInErrorContext:off
            (
              inner.generateText as (
                o: unknown,
              ) => Effect.Effect<LanguageModel.GenerateTextResponse<Record<string, Tool.Any>>, unknown, unknown>
            )(options),
          )) as LanguageModel.Service['generateText'],

        streamText: ((options: unknown) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const startMs = yield* Clock.currentTimeMillis
              const correlationId = yield* CurrentCorrelationId
              const failedRef = yield* Ref.make(false)
              return (inner.streamText as (o: unknown) => Stream.Stream<unknown, unknown, unknown>)(options).pipe(
                Stream.tapCause(cause =>
                  Cause.hasInterruptsOnly(cause) ?
                    Effect.void
                  : Ref.set(failedRef, true).pipe(
                      Effect.flatMap(() =>
                        Effect.gen(function* () {
                          const endMs = yield* Clock.currentTimeMillis
                          yield* eventStore
                            .append({
                              actor: 'host',
                              correlationId,
                              kind: EventKind.LlmCallCompleted,
                              occurredAt: DateTime.formatIso(yield* DateTime.now),
                              payload: {
                                durationMs: endMs - startMs,
                                errorClass: extractErrorClass(cause),
                                model,
                                success: false,
                              },
                              schemaV: 1,
                              sessionId: untracedSessionId,
                              storyRef: 'untraced',
                              tenantId: 'default',
                            })
                            .pipe(Effect.orDie)
                        }),
                      ),
                    ),
                ),
                Stream.ensuring(
                  Effect.gen(function* () {
                    if (yield* Ref.get(failedRef)) {
                      return
                    } // failure event already emitted
                    const endMs = yield* Clock.currentTimeMillis
                    yield* eventStore
                      .append({
                        actor: 'host',
                        correlationId,
                        kind: EventKind.LlmCallCompleted,
                        occurredAt: DateTime.formatIso(yield* DateTime.now),
                        payload: { durationMs: endMs - startMs, model, success: true },
                        schemaV: 1,
                        sessionId: untracedSessionId,
                        storyRef: 'untraced',
                        tenantId: 'default',
                      })
                      .pipe(Effect.orDie)
                  }),
                ),
              )
            }),
          )) as LanguageModel.Service['streamText'],
      })
    }),
  )

export const OpenAiCompatLlmProvider = {
  layer: (opts?: { baseUrl?: string; model?: string }) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const baseUrl = opts?.baseUrl ?? (yield* LLM_BASE_URL)
        // 17.8: prefer the persisted Settings value over the static Config default so the
        // back-office model browser actually steers traffic. Falls back to LLM_MODEL config
        // when Settings is unreadable (boot-before-file). Layer-init only — takes effect on
        // next process start (consistent with prior behaviour).
        const settingsSnapshot = yield* Effect.serviceOption(Settings).pipe(
          Effect.flatMap(opt =>
            opt._tag === 'Some' ?
              opt.value.get().pipe(
                Effect.map(s => ({ apiKey: s.llmApiKey, model: s.llmModel })),
                Effect.orElseSucceed(() => null as { apiKey: string; model: string } | null),
              )
            : Effect.succeed(null as { apiKey: string; model: string } | null),
          ),
        )
        // Empty-string llmModel must NOT shadow the LlmRouter fallback.
        // Precedence: explicit override → Settings → LlmRouter (StaticLlmRouter reads LLM_MODEL env).
        const settingsModel = settingsSnapshot?.model
        const router = yield* LlmRouter
        const routedModel = yield* router.route({ role: 'georges' })
        const model =
          opts?.model ?? (settingsModel !== undefined && settingsModel !== '' ? settingsModel : routedModel.model)
        const apiKey = settingsSnapshot?.apiKey ?? ''
        // Capture EventStore for the middleware + telemetry layers.
        const eventStore = yield* EventStore

        // Layer that wraps FetchHttpClient with P7/P10/P52 middleware (all Effect-native).
        const innerClientLayer = makeInnerClientLayer(baseUrl, model, eventStore).pipe(
          Layer.provide(FetchHttpClient.layer),
        )

        const baseLayer = OpenAiLanguageModel.layer({ model }).pipe(
          Layer.provide(
            OpenAiClient.layer({
              apiUrl: baseUrl,
              ...(apiKey !== '' ? { apiKey: Redacted.make(apiKey) } : {}),
            }),
          ),
          Layer.provide(innerClientLayer),
        )

        return makeTelemetryLayer(model, eventStore).pipe(Layer.provide(baseLayer))
      }),
    ),
}
