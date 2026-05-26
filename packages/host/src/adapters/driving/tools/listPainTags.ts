import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { AdminQuery } from '../../../ports/driving/AdminQuery.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const FailureSchema = Schema.Struct({ message: Schema.String })

export const ListPainTagsTool = Tool.make('list-pain-tags', {
  description: 'Returns all defined PAIN tag definitions (tagId, name, color, meaning).',
  failure: FailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({}),
  success: Schema.Array(
    Schema.Struct({
      color: Schema.String,
      meaning: Schema.String,
      name: Schema.String,
      tagId: Schema.String,
    }),
  ),
})

export const listPainTagsHandler = Effect.fn('GeorgesToolkit.listPainTags')(function* (_: Record<string, never>) {
  yield* checkPolicy('list-pain-tags')
  const query = yield* AdminQuery
  const tags = yield* query.listPainTags().pipe(Effect.orDie)
  yield* emitCorroborator('list-pain-tags', { count: tags.length })
  return tags.map(t => ({ color: t.color, meaning: t.meaning, name: t.name, tagId: t.tagId }))
})
