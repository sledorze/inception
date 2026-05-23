// promise-bridge: intentional — globalThis.fetch call to the LMStudio /v1/models endpoint.
import { Effect, Option, Schema } from 'effect'
import { Settings } from '../ports/driven/Settings.ts'

export interface LmStudioModelsResult {
  readonly models: readonly string[]
}

// LMStudio + OpenAI return `{ object: 'list', data: [{ id, ... }, ...] }`.
// We decode `data[].id` only — every other field is ignored.
const ModelsResponse = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: Schema.String })),
})
const decodeModels = Schema.decodeUnknownOption(ModelsResponse)

const empty: LmStudioModelsResult = { models: [] }

/**
 * Browses the currently-loaded LMStudio model list (17.8). Returns an empty
 * list (never fails) when the endpoint is unreachable — the back-office falls
 * back to the free-text input in that case.
 *
 * URL normalisation: LMStudio serves the OpenAI-compat surface under `/v1/`,
 * but users sometimes write the base URL without the `/v1` suffix. We strip
 * a trailing `/v1` (if present) and always request `<base>/v1/models`, so
 * both `http://host:1235` and `http://host:1235/v1` land on the right endpoint.
 */
export const listLmStudioModels = Effect.fn('Application.listLmStudioModels')(function* () {
  const settings = yield* Settings
  const s = yield* settings
    .get()
    .pipe(Effect.orElseSucceed(() => ({ llmApiKey: '', llmBaseUrl: '' }) as { llmApiKey: string; llmBaseUrl: string }))
  const baseUrl = s.llmBaseUrl.replace(/\/$/, '').replace(/\/v1$/, '')
  if (baseUrl === '') {
    return empty
  }

  const headers: Record<string, string> = s.llmApiKey !== '' ? { Authorization: `Bearer ${s.llmApiKey}` } : {}

  const raw: unknown = yield* Effect.tryPromise({
    catch: (): unknown => null,
    try: async () => {
      const res = await fetch(`${baseUrl}/v1/models`, { headers })
      if (!res.ok) {
        return null
      }
      return (await res.json()) as unknown
    },
  }).pipe(Effect.orElseSucceed(() => null))

  return Option.match(decodeModels(raw), {
    onNone: () => empty,
    onSome: parsed => ({ models: parsed.data.map(m => m.id).filter(id => id !== '') }) satisfies LmStudioModelsResult,
  })
})
