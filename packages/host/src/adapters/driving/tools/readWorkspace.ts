import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const ReadWorkspaceTool = Tool.make('read-workspace', {
  description: 'Reads a file from the managed workspace. Returns file contents as a string.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ path: Schema.String }),
  success: Schema.Struct({ content: Schema.String }),
})

export const makeReadWorkspaceHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'workspace' | 'emitCorroborator'>,
) =>
  Effect.fn('GeorgesToolkit.readWorkspace')(function* ({ path: wsPath }: { path: string }) {
    yield* deps.checkPolicy('read-workspace')
    const content = yield* deps.workspace
      .read(wsPath)
      .pipe(Effect.mapError(e => ({ message: `read failed: ${e.path} — ${String(e.cause)}` })))
    yield* deps.emitCorroborator('read-workspace', { path: wsPath })
    return { content }
  })
