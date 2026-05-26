import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { AdminQuery } from '../../../ports/driving/AdminQuery.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'

export const ListPainItemsTool = Tool.make('list-pain-items', {
  description: 'Lists all currently open PAIN items. Use before open-pain-item to avoid duplicates.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({}),
  success: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      severity: Schema.String,
      title: Schema.String,
    }),
  ),
})

export const listPainItemsHandler = Effect.fn('GeorgesToolkit.listPainItems')(function* () {
  yield* checkPolicy('list-pain-items')

  const adminQuery = yield* AdminQuery
  const pains = yield* adminQuery
    .pain()
    .pipe(Effect.mapError(e => ({ message: `AdminQuery.pain failed: ${String(e.cause)}` })))

  return pains.map(p => ({ id: p.id, severity: p.severity, title: p.title }))
})
