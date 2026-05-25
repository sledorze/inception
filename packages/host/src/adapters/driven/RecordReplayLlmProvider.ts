/**
 * LLM adapter: record/replay/fake cassette provider for deterministic testing.
 *
 * Record mode: delegates to the underlying OpenAI-compat endpoint with
 * temperature=0 + seed=42, writes each response to CassetteStore keyed by
 * a stable request hash (model + messages[].{role,content} + tools sorted by name).
 *
 * Replay mode: serves responses from CassetteStore; fails loudly on a miss.
 *
 * Fake mode: returns canned responses without any I/O or network calls.
 *   - If the last user message is "help me" and there are no tool-result messages
 *     in the history, returns a request-clarification tool call.
 *   - Otherwise returns a plain text reply.
 *   Used by playwright.config.ts webServer by default (LLM_MODE=fake).
 *
 * Volatile fields excluded from the hash: message IDs, tool_call_id,
 * timestamps, reasoning_content, correlationId.
 *
 * Cassette storage is abstracted behind CassetteStore (FileSystemCassetteStore in prod,
 * InMemoryCassetteStore in tests). No FileSystem dependency here.
 *
 * Effect-native: uses HttpClient.transform middleware — no Promise chains, no bridge zone.
 */
import type { Context } from 'effect'
import { Config, Effect, Layer, Option, Schema } from 'effect'
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat'
import * as HttpClient from 'effect/unstable/http/HttpClient'
import * as HttpBody from 'effect/unstable/http/HttpBody'
import * as HttpClientRequest from 'effect/unstable/http/HttpClientRequest'
import * as HttpClientResponse from 'effect/unstable/http/HttpClientResponse'
import { FetchHttpClient } from 'effect/unstable/http'
import { createHash } from 'node:crypto'
import { CassetteStore } from '../../ports/driven/CassetteStore.ts'

const LLM_BASE_URL = Config.string('LLM_BASE_URL').pipe(Config.withDefault('http://host.docker.internal:1235/v1'))
const LLM_MODEL = Config.string('LLM_MODEL').pipe(Config.withDefault('local-model'))

export type RecordReplayMode = 'record' | 'replay' | 'fake'

// Canonical value lives in packages/shared-api/src/contract.ts FAKE_CLARIFY_TRIGGER.
// Keep in sync if changed.
const FAKE_CLARIFY_TRIGGER = 'help me'

// Schema for the subset of the LLM request body we access structurally (P27: no blind as-casts).
const LlmRequestMessage = Schema.Struct({
  content: Schema.optional(Schema.NullOr(Schema.Unknown)),
  role: Schema.optional(Schema.String),
})
const LlmRequestTool = Schema.Struct({
  function: Schema.optional(Schema.NullOr(Schema.Struct({ name: Schema.optional(Schema.String) }))),
})
const LlmRequestBody = Schema.Struct({
  messages: Schema.optional(Schema.Array(LlmRequestMessage)),
  model: Schema.optional(Schema.String),
  tools: Schema.optional(Schema.Array(LlmRequestTool)),
})
type LlmRequestBody = typeof LlmRequestBody.Type
const decodeLlmRequestBody = Schema.decodeUnknownOption(LlmRequestBody)
const emptyBody: LlmRequestBody = {}

function makeFakeWebResponse(body: LlmRequestBody): Response {
  const messages = body.messages ?? []
  const hasToolResult = messages.some(m => m.role === 'tool')
  const userMsgs = messages.filter(m => m.role === 'user')
  const lastUserContent = String(userMsgs.at(-1)?.content ?? '')
    .toLowerCase()
    .trim()

  const callClarify = !hasToolResult && userMsgs.length === 1 && lastUserContent === FAKE_CLARIFY_TRIGGER
  const responseBody =
    callClarify ?
      {
        choices: [
          {
            finish_reason: 'tool_calls',
            index: 0,
            message: {
              content: null,
              role: 'assistant',
              tool_calls: [
                {
                  function: {
                    arguments: '{"question":"What specifically do you need help with?"}',
                    name: 'request-clarification',
                  },
                  id: 'call_fake001',
                  type: 'function',
                },
              ],
            },
          },
        ],
        created: 1_700_000_000,
        id: 'fake-tool-001',
        model: 'fake',
        object: 'chat.completion',
        usage: { completion_tokens: 15, prompt_tokens: 10, total_tokens: 25 },
      }
    : {
        choices: [
          {
            finish_reason: 'stop',
            index: 0,
            message: {
              content: 'This is a deterministic fake LLM response for e2e testing.',
              role: 'assistant',
            },
          },
        ],
        created: 1_700_000_000,
        id: 'fake-text-001',
        model: 'fake',
        object: 'chat.completion',
        usage: { completion_tokens: 10, prompt_tokens: 10, total_tokens: 20 },
      }
  return new Response(JSON.stringify(responseBody), { headers: { 'Content-Type': 'application/json' }, status: 200 })
}

function computeRequestHash(body: LlmRequestBody): string {
  const model = body.model ?? ''
  const messages = (body.messages ?? []).map(m => ({ content: m.content, role: m.role }))
  const tools = [...(body.tools ?? [])].sort((a, b) => (a.function?.name ?? '').localeCompare(b.function?.name ?? ''))
  return createHash('sha256').update(JSON.stringify({ messages, model, tools })).digest('hex')
}

// Decode request body bytes synchronously — @effect/platform sends bodies as Uint8Array.
function extractBodyText(request: HttpClientRequest.HttpClientRequest): string {
  const body = request.body
  if (body._tag === 'Uint8Array') {
    return new TextDecoder().decode(body.body)
  }
  return '{}'
}

// Effect-native HttpClient middleware: intercepts LLM requests for cassette record/replay/fake.
// CassetteStore is captured from the outer Layer.unwrap closure — no context requirement added to callers.
const makeRecordReplayClientLayer = (
  mode: RecordReplayMode,
  cassetteStore: Context.Service.Shape<typeof CassetteStore>,
): Layer.Layer<HttpClient.HttpClient, never, HttpClient.HttpClient> =>
  Layer.effect(
    HttpClient.HttpClient,
    Effect.gen(function* () {
      const baseClient = yield* HttpClient.HttpClient
      return HttpClient.transform(baseClient, (effect, request) =>
        Effect.gen(function* () {
          const bodyText = extractBodyText(request)
          // @effect-diagnostics-next-line preferSchemaOverJson:off
          // @effect-diagnostics-next-line anyUnknownInErrorContext:off
          const rawParsed: unknown = yield* Effect.try({
            catch: (e): Error => (e instanceof Error ? e : new Error(String(e))),
            try: () => JSON.parse(bodyText) as unknown,
          }).pipe(Effect.catch(() => Effect.succeed({} as unknown)))
          const body = Option.getOrElse(decodeLlmRequestBody(rawParsed), () => emptyBody)
          const hash = computeRequestHash(body)

          if (mode === 'fake') {
            return HttpClientResponse.fromWeb(request, makeFakeWebResponse(body))
          }

          if (mode === 'replay') {
            const contentOpt = yield* cassetteStore.read(hash).pipe(Effect.orDie)
            if (Option.isNone(contentOpt)) {
              return yield* Effect.die(new Error(`Cassette miss: no recorded response for hash ${hash}`))
            }
            return HttpClientResponse.fromWeb(
              request,
              new Response(contentOpt.value, { headers: { 'Content-Type': 'application/json' }, status: 200 }),
            )
          }

          // record: serve existing cassette when present; otherwise call live endpoint with
          // deterministic settings (temperature=0, seed=42) and persist the response.
          const existingOpt = yield* cassetteStore.read(hash).pipe(Effect.orDie)
          if (Option.isSome(existingOpt)) {
            return HttpClientResponse.fromWeb(
              request,
              new Response(existingOpt.value, { headers: { 'Content-Type': 'application/json' }, status: 200 }),
            )
          }

          // @effect-diagnostics-next-line preferSchemaOverJson:off
          const deterministicText = yield* Effect.try({
            catch: (e): Error => (e instanceof Error ? e : new Error(String(e))),
            try: () => JSON.stringify({ ...(rawParsed as Record<string, unknown>), seed: 42, temperature: 0 }), // cast: JSON.parse returns any; spread requires object; schema-decode confirmed object shape above
          }).pipe(Effect.catch(() => Effect.succeed(bodyText)))
          const deterministicRequest = HttpClientRequest.setBody(
            request,
            HttpBody.text(deterministicText, 'application/json'),
          )
          const response = yield* baseClient.postprocess(Effect.succeed(deterministicRequest))
          const text = yield* response.text
          yield* cassetteStore.write(hash, text).pipe(Effect.orDie)
          return HttpClientResponse.fromWeb(
            request,
            new Response(text, { headers: { 'Content-Type': 'application/json' }, status: response.status }),
          )
        }),
      ) as unknown as HttpClient.HttpClient
    }),
  )

export const RecordReplayLlmProvider = {
  layer: (opts: { mode: RecordReplayMode; model?: string; baseUrl?: string }) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const baseUrl = opts.baseUrl ?? (yield* LLM_BASE_URL)
        const model = opts.model ?? (yield* LLM_MODEL)
        const cassetteStore = yield* CassetteStore

        const clientLayer = makeRecordReplayClientLayer(opts.mode, cassetteStore).pipe(
          Layer.provide(FetchHttpClient.layer),
        )

        return OpenAiLanguageModel.layer({ model }).pipe(
          Layer.provide(OpenAiClient.layer({ apiUrl: baseUrl })),
          Layer.provide(clientLayer),
        )
      }),
    ),
}
