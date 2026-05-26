import { Effect, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonOk, parseBody, withRole } from '../adapters/driving/http/guards.ts'
import { LlmConnectivity } from '../domain/llmConnectivity.ts'
import type { AppSettings } from '../ports/driven/Settings.ts'
import { AppSettingsSchema, Settings } from '../ports/driven/Settings.ts'

export const settingsGetRoute = HttpRouter.add(
  'GET',
  '/api/settings',
  withRole('admin')(
    Effect.gen(function* () {
      const settings = yield* Settings
      const current = yield* settings.get()
      const conn = yield* LlmConnectivity
      const { lastError, lastGoodUrl } = conn.getState()
      return jsonOk({ ...current, llmLastError: lastError, llmLastGoodUrl: lastGoodUrl })
    }),
  ),
)

// Each field optional; Schema.optional encodes presence/absence under exactOptionalPropertyTypes.
const PartialAppSettingsSchema = Schema.Struct({
  llmBaseUrl: Schema.optional(AppSettingsSchema.fields.llmBaseUrl),
  llmModel: Schema.optional(AppSettingsSchema.fields.llmModel),
  sessionMaxTurns: Schema.optional(AppSettingsSchema.fields.sessionMaxTurns),
})

export const settingsPatchRoute = HttpRouter.add(
  'PATCH',
  '/api/settings',
  withRole('admin')(
    Effect.gen(function* () {
      const body = yield* parseBody(PartialAppSettingsSchema)
      // Drop keys whose value is undefined before passing to patch (exactOptionalPropertyTypes
      // means Partial<AppSettings> has absent keys, not undefined-valued keys).
      const updates = Object.fromEntries(
        Object.entries(body ?? {}).filter(([, v]) => v !== undefined),
      ) as Partial<AppSettings> // cast: Object.fromEntries loses key specificity; filter above removed undefined values
      const settings = yield* Settings
      const updated = yield* settings.patch(updates)
      return jsonOk(updated)
    }),
  ),
)
