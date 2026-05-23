/**
 * Browse the running LMStudio model pool (17.8).
 *
 * Uses HttpClient (effect/unstable/http) instead of global fetch to stay inside
 * the Effect runtime — the tsgo `globalFetchInEffect` rule enforces this. The
 * back-office Browse button hits the admin route that calls this service.
 *
 * URL normalisation: LMStudio's OpenAI-compat surface lives at `/v1/`. Users
 * sometimes type the base URL with or without the suffix; we strip a trailing
 * `/v1` and always request `<base>/v1/models` so both forms work.
 *
 * Auth: when llmApiKey is set in Settings, sent as `Authorization: Bearer …`
 * (LMStudio 0.3.30+ and OpenAI require this).
 *
 * Failure mode: returns an empty list on any unreachable / unparseable / 4xx,
 * never raising. The UI falls back to the free-text Input in that case.
 */
import { Effect, Schema } from 'effect'
import * as HttpClient from 'effect/unstable/http/HttpClient'
import * as HttpClientResponse from 'effect/unstable/http/HttpClientResponse'
import { Settings } from '../ports/driven/Settings.ts'

export interface LmStudioModelsResult {
  readonly models: readonly string[]
}

// OpenAI / LMStudio response shape: `{ object: 'list', data: [{ id, ... }, ...] }`.
const ModelsResponse = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: Schema.String })),
})

const empty: LmStudioModelsResult = { models: [] }

export const listLmStudioModels = Effect.fn('Application.listLmStudioModels')(function* () {
  const settings = yield* Settings
  const s = yield* settings.get().pipe(Effect.orElseSucceed(() => ({ llmApiKey: '', llmBaseUrl: '' })))
  const baseUrl = s.llmBaseUrl.replace(/\/$/, '').replace(/\/v1$/, '')
  if (baseUrl === '') {
    return empty
  }

  const client = yield* HttpClient.HttpClient
  const headers: Record<string, string> = s.llmApiKey !== '' ? { Authorization: `Bearer ${s.llmApiKey}` } : {}

  return yield* client.get(`${baseUrl}/v1/models`, { headers }).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(ModelsResponse)),
    Effect.map(
      (parsed): LmStudioModelsResult => ({
        models: parsed.data.map(m => m.id).filter(id => id !== ''),
      }),
    ),
    Effect.orElseSucceed(() => empty),
  )
})
