import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { WorkItemGateway } from '../../../ports/driving/WorkItemGateway.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const FailureSchema = Schema.Struct({ message: Schema.String })

export const DefinePainTagTool = Tool.make('define-pain-tag', {
  description: 'Creates a new PAIN tag taxonomy entry with a tagId, name, color, and meaning.',
  failure: FailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({
    color: Schema.String,
    meaning: Schema.String,
    name: Schema.String,
    tagId: Schema.String,
  }),
  success: Schema.Struct({ tagId: Schema.String }),
})

export const definePainTagHandler = Effect.fn('GeorgesToolkit.definePainTag')(function* ({
  color,
  meaning,
  name,
  tagId,
}: {
  color: string
  meaning: string
  name: string
  tagId: string
}) {
  yield* checkPolicy('define-pain-tag')
  const gateway = yield* WorkItemGateway
  yield* gateway.definePainTag({ color, meaning, name, tagId }).pipe(Effect.orDie)
  yield* emitCorroborator('define-pain-tag', { tagId })
  return { tagId }
})
