import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { WorkItemGateway } from '../../../ports/driving/WorkItemGateway.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const FailureSchema = Schema.Struct({ message: Schema.String })

export const TagPainItemTool = Tool.make('tag-pain-item', {
  description: 'Applies or removes a tag from a PAIN item. Pass action="tag" to add, action="untag" to remove.',
  failure: FailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({
    action: Schema.Literals(['tag', 'untag']),
    painId: Schema.String,
    tagId: Schema.String,
  }),
  success: Schema.Struct({ action: Schema.Literals(['tag', 'untag']), painId: Schema.String, tagId: Schema.String }),
})

export const tagPainItemHandler = Effect.fn('GeorgesToolkit.tagPainItem')(function* ({
  action,
  painId,
  tagId,
}: {
  action: 'tag' | 'untag'
  painId: string
  tagId: string
}) {
  yield* checkPolicy('tag-pain-item')
  const gateway = yield* WorkItemGateway
  if (action === 'tag') {
    yield* gateway.tagPainItem({ painId, tagId }).pipe(Effect.orDie)
  } else {
    yield* gateway.untagPainItem({ painId, tagId }).pipe(Effect.orDie)
  }
  yield* emitCorroborator('tag-pain-item', { action, painId, tagId })
  return { action, painId, tagId }
})
