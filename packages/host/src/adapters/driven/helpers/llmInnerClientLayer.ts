/**
 * HTTP middleware layer for OpenAiCompatLlmProvider.
 * Handles P7 (reasoning promotion), P10 (shape alerts), P52 (URL rewriting),
 * and reasoning text capture (LlmReasoningCaptured event).
 */
import type { Context } from 'effect'
import { DateTime, Effect, Layer, Option, Result, Schema } from 'effect'
import * as HttpClient from 'effect/unstable/http/HttpClient'
import * as HttpClientRequest from 'effect/unstable/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/unstable/http/HttpClientResponse'
import { EventKind } from '../../../domain/events.ts'
import { untracedSessionId } from '../../../domain/ids.ts'
import { LlmConnectivity } from '../../../domain/llmConnectivity.ts'
import { CurrentCorrelationId } from '../../../domain/tracing.ts'
import type { EventStore } from '../../../ports/driven/EventStore.ts'
import { Settings } from '../../../ports/driven/Settings.ts'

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

// Effect-based HttpClient middleware: P52 URL rewriting + P7 reasoning content + P10 shape alert.
// eventStore + model are captured from the outer Layer.unwrap closure; Settings is captured at
// layer-build time and .get() is called per-request to read the live Ref.
export const makeInnerClientLayer = (
  bootApiUrl: string,
  model: string,
  eventStore: Context.Service.Shape<typeof EventStore>,
): Layer.Layer<HttpClient.HttpClient, never, HttpClient.HttpClient> =>
  Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      const maybeSettings = yield* Effect.serviceOption(Settings)
      const baseClient = yield* HttpClient.HttpClient
      return HttpClient.transform(baseClient, (effect, request) =>
        Effect.gen(function* () {
          for (;;) {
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

            const rawObj = rawBody as Record<string, unknown>
            const choices = rawObj['choices']
            if (Array.isArray(choices)) {
              for (const choice of choices) {
                const msg = (choice as Record<string, unknown>)['message']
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

                const { content, reasoning_content: reasoning } = decoded.value

                // Capture reasoning text to EventStore whenever present.
                if (reasoning !== undefined && reasoning.length > 0) {
                  yield* eventStore
                    .append({
                      actor: 'host',
                      correlationId: yield* CurrentCorrelationId,
                      kind: EventKind.LlmReasoningCaptured,
                      occurredAt: DateTime.formatIso(yield* DateTime.now),
                      payload: { model, reasoningText: reasoning },
                      schemaV: 1,
                      sessionId: untracedSessionId,
                      storyRef: 'untraced',
                      tenantId: 'default',
                    })
                    .pipe(Effect.orDie)
                }

                // P7: when content is blank and reasoning_content is present, promote it.
                if (
                  (content === null || content === undefined || content.trim() === '') &&
                  reasoning !== undefined &&
                  reasoning.length > 0
                ) {
                  ;(msg as Record<string, unknown>)['content'] = reasoning
                }
              }
            }

            return HttpClientResponse.fromWeb(response.request, Response.json(rawBody, { status: response.status }))
          }
        }),
      ) as unknown as HttpClient.HttpClient
    }),
  )
