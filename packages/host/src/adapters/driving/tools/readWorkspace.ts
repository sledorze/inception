import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { WorkspaceMount } from '../../../ports/driven/WorkspaceMount.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const ReadWorkspaceTool = Tool.make('read-workspace', {
  description: 'Reads a file from the managed workspace. Returns file contents as a string.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ path: Schema.String }),
  success: Schema.Struct({ content: Schema.String }),
})

export const readWorkspaceHandler = Effect.fn('GeorgesToolkit.readWorkspace')(function* ({
  path: wsPath,
}: {
  path: string
}) {
  yield* checkPolicy('read-workspace')
  const workspace = yield* WorkspaceMount
  const content = yield* workspace
    .read(wsPath)
    .pipe(Effect.mapError(e => ({ message: `read failed: ${e.path} — ${String(e.cause)}` })))
  yield* emitCorroborator('read-workspace', { path: wsPath })
  return { content }
})
