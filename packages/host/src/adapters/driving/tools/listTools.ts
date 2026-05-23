import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { ToolRegistry } from '../../../ports/driven/ToolRegistry.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const ToolDescriptorSchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Unknown,
  name: Schema.String,
})

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const ListToolsTool = Tool.make('list-tools', {
  description: 'Returns the list of tools available for a given role. Call this first to discover your capabilities.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ role: Schema.String }),
  success: Schema.Array(ToolDescriptorSchema),
})

export const listToolsHandler = Effect.fn('GeorgesToolkit.listTools')(function* ({ role }: { role: string }) {
  yield* checkPolicy('list-tools')
  const registry = yield* ToolRegistry
  const tools = yield* registry.listTools(role)
  yield* emitCorroborator('list-tools', { role })
  return tools.map(t => ({ description: t.description, inputSchema: t.inputSchema, name: t.name }))
})
