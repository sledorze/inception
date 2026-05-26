/**
 * LLM adapter: @effect/ai-openai-compat → LanguageModel (§13, L2.14).
 *
 * Wires OpenAiClient + FetchHttpClient into LanguageModel.LanguageModel.
 * Replaces the hand-rolled OpenAiLlmProvider (AL.7 adoption).
 * Target: LMStudio (or any OpenAI-compatible endpoint) via LLM_BASE_URL env.
 *
 * All interceptors are Effect-based (HttpClient.transform middleware) — no Promise chains.
 *   P7  — promote reasoning_content → content for blank-content messages.
 *   P10 — emit UnknownShapeObserved when a message fails LmMessage decode.
 *   P52 — rewrite the boot-time API URL to Settings.llmBaseUrl per request.
 *   17.7 — emit LlmCallCompleted with timing + token counts via LanguageModel telemetry wrapper.
 */
import type { Context } from 'effect'
import { Cause, Clock, Config, DateTime, Effect, Layer, Option, Redacted, Ref, Result, Schema, Stream } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import type * as AiResponse from 'effect/unstable/ai/Response'
import type * as Tool from 'effect/unstable/ai/Tool'
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat'
import * as HttpClient from 'effect/unstable/http/HttpClient'
import * as HttpClientRequest from 'effect/unstable/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/unstable/http/HttpClientResponse'
import { FetchHttpClient } from 'effect/unstable/http'
import { EventKind } from '../../domain/events.ts'
import { untracedSessionId } from '../../domain/ids.ts'
import { LlmConnectivity } from '../../domain/llmConnectivity.ts'
import { CurrentCorrelationId } from '../../domain/tracing.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { LlmRouter } from '../../ports/driven/LlmRouter.ts'
import { Settings } from '../../ports/driven/Settings.ts'

const LLM_BASE_URL = Config.string('LLM_BASE_URL').pipe(Config.withDefault('http://172.15.8.149:1235/v1'))

// Schema for the subset of the LMStudio/OpenAI-compat message shape we care about (P7).
const LmMessage = Schema.Struct({
  content: Schema.optional(Schema.NullOr(Schema.String)),
  reasoning_content: Schema.optional(Schema.String),
})

// Partial response schema — validates before any property access (P27: no blind as-casts).
const OpenAiResponseBody = Schema.Struct({
  choices: Schema.optional(Schema.Array(Schema.Struct({ message: Schema.optional(Schema.NullOr(Schema.Unknown)) }))),
})

const decodeResponseBody = Schema.decodeUnknownOption(OpenAiResponseBody)
const decodeLmMessage = Schema.decodeUnknownOption(LmMessage)

// Rewrites the boot-time URL prefix to the live Settings URL (P52).
const rewriteUrl = (url: string, bootApiUrl: string, liveBaseUrl: string): string => {
  if (!url.startsWith(bootApiUrl)) {
    return url
  }
  const suffix = url.slice(bootApiUrl.length)
  return liveBaseUrl.replace(/\/$/, '') + (suffix.startsWith('/') ? suffix : '/' + suffix)
}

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

// Effect-based HttpClient middleware: P52 URL rewriting + P7 reasoning content + P10 shape alert.
// Replaces the old makeReasoningAwareFetch Promise bridge — no .then() chains needed.
// eventStore + conn are captured from the outer Layer.unwrap closure; Settings is captured at
// layer-build time (where settingsLayer IS provided) and .get() is called per-request to read the
// live Ref — this ensures Activity fibers (which don't inherit Settings in their context) still
// get the correct URL without needing Settings re-provided at call time.
// On TransportError the middleware records the error via LlmConnectivity, blocks until the URL
// changes (STM TxRef.awaitUrlChange), then retries — so no request ever fails permanently due
// to a connectivity issue.
const makeInnerClientLayer = (
  bootApiUrl: string,
  eventStore: Context.Service.Shape<typeof EventStore>,
): Layer.Layer<HttpClient.HttpClient, never, HttpClient.HttpClient> =>
  Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      // P52: capture Settings at layer-build time (it IS in scope here via Layer.provide(settingsLayer)).
      // Per-request, call settings.get() to read the live Ref — URL changes take effect immediately
      // without needing Settings in the Activity fiber context at call time.
      const maybeSettings = yield* Effect.serviceOption(Settings)
      const baseClient = yield* HttpClient.HttpClient
      return HttpClient.transform(baseClient, (effect, request) =>
        Effect.gen(function* () {
          for (;;) {
            // P52: re-read live URL each iteration so retries pick up the newly saved URL.
            const liveBaseUrl =
              Option.isSome(maybeSettings) ?
                yield* maybeSettings.value.get().pipe(
                  Effect.map(s => (s.llmBaseUrl !== '' ? s.llmBaseUrl : null) as string | null),
                  Effect.orElseSucceed(() => null as string | null),
                )
              : null

            const capturedUrl = liveBaseUrl ?? bootApiUrl
            const resolvedEffect =
              liveBaseUrl !== null ?
                baseClient.postprocess(
                  Effect.succeed(HttpClientRequest.setUrl(request, rewriteUrl(request.url, bootApiUrl, liveBaseUrl))),
                )
              : effect

            const res = yield* Effect.result(resolvedEffect)

            if (Result.isFailure(res)) {
              const err = res.failure
              if (err.reason._tag === 'TransportError') {
                yield* conn.setError(capturedUrl, err.message)
                yield* conn.awaitUrlChange(capturedUrl)
                continue
              }
              return yield* err
            }

            const response = res.success
            yield* conn.setOk(capturedUrl)

            // P7 + P10: only process JSON responses.
            const ct = response.headers['content-type'] ?? ''
            if (!ct.includes('application/json')) {
              return response
            }

            const rawBody = yield* response.json

            if (Option.isNone(decodeResponseBody(rawBody))) {
              return HttpClientResponse.fromWeb(response.request, Response.json(rawBody, { status: response.status }))
            }

            const rawObj = rawBody as Record<string, unknown> // cast: decodeResponseBody confirmed rawBody is an object
            const choices = rawObj['choices']
            if (Array.isArray(choices)) {
              for (const choice of choices) {
                const msg = (choice as Record<string, unknown>)['message'] // cast: choices elements are unknown
                if (msg === undefined || msg === null) {
                  continue
                }

                const decoded = decodeLmMessage(msg)
                if (Option.isNone(decoded)) {
                  // P10: unknown message shape — persist event, continue.
                  yield* eventStore
                    .append({
                      actor: 'host',
                      correlationId: yield* CurrentCorrelationId,
                      kind: EventKind.UnknownShapeObserved,
                      occurredAt: DateTime.formatIso(yield* DateTime.now),
                      payload: { message: msg },
                      schemaV: 1,
                      sessionId: untracedSessionId,
                      storyRef: 'untraced',
                      tenantId: 'default',
                    })
                    .pipe(Effect.orDie)
                  continue
                }

                // P7: when content is blank and reasoning_content is present, promote it.
                const { content, reasoning_content: reasoning } = decoded.value
                if (
                  (content === null || content === undefined || content.trim() === '') &&
                  reasoning !== undefined &&
                  reasoning.length > 0
                ) {
                  ;(msg as Record<string, unknown>)['content'] = reasoning // cast: decodeLmMessage confirmed msg is an object
                }
              }
            }

            // Reconstruct response; Content-Length would be stale on the original headers.
            return HttpClientResponse.fromWeb(response.request, Response.json(rawBody, { status: response.status }))
          }
        }),
      ) as unknown as HttpClient.HttpClient
    }),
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
        const innerClientLayer = makeInnerClientLayer(baseUrl, eventStore).pipe(Layer.provide(FetchHttpClient.layer))

        const baseLayer = OpenAiLanguageModel.layer({ model }).pipe(
          Layer.provide(
            OpenAiClient.layer({
              apiUrl: baseUrl,
              ...(apiKey !== '' ? { apiKey: Redacted.make(apiKey) } : {}),
            }),
          ),
          Layer.provide(innerClientLayer),
        )

        // 17.7: wrap LanguageModel with telemetry (Effect-native, no Promise chains).
        return makeTelemetryLayer(model, eventStore).pipe(Layer.provide(baseLayer))
      }),
    ),
}
