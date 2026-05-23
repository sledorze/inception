import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { ToolRegistry } from '../../../ports/driven/ToolRegistry.ts'
import { WorkspaceMount } from '../../../ports/driven/WorkspaceMount.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const WriteWorkspaceTool = Tool.make('write-workspace', {
  description: 'Writes content to a file in the managed workspace. Requires a role with write permission.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ content: Schema.String, path: Schema.String, role: Schema.String }),
  success: Schema.Struct({ path: Schema.String }),
})

export const writeWorkspaceHandler = Effect.fn('GeorgesToolkit.writeWorkspace')(function* ({
  content,
  path: wsPath,
  role,
}: {
  content: string
  path: string
  role: string
}) {
  yield* checkPolicy('write-workspace')
  // L2.2: enforce role-scoped mutability before touching the filesystem
  const registry = yield* ToolRegistry
  const availableTools = yield* registry.listTools(role)
  if (!availableTools.some(t => t.name === 'write-workspace')) {
    return yield* Effect.fail({
      message: `Permission denied: write-workspace is not in the tool surface for role '${role}'`,
    })
  }
  const workspace = yield* WorkspaceMount
  yield* workspace
    .write(wsPath, content)
    .pipe(Effect.mapError(e => ({ message: `write failed: ${e.path} — ${String(e.cause)}` })))
  yield* emitCorroborator('write-workspace', { path: wsPath, role })
  return { path: wsPath }
})
