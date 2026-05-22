import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { HandleId } from '../../../domain/ids.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const FetchHandleShapeTool = Tool.make('fetch-handle-shape', {
  description: 'Returns the schema and a redacted sample for a data handle. Never returns raw bytes (L1.3).',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ handleId: HandleId, role: Schema.String }),
  success: Schema.Struct({ redactedSample: Schema.Unknown, schema: Schema.Unknown }),
})

export const makeFetchHandleShapeHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'registry' | 'handleRegistry' | 'emitCorroborator'>,
) =>
  Effect.fn('GeorgesToolkit.fetchHandleShape')(function* ({ handleId, role }: { handleId: HandleId; role: string }) {
    yield* deps.checkPolicy('fetch-handle-shape')
    // L2.2: role must have fetch-handle-shape in its surface
    const availableTools = yield* deps.registry.listTools(role)
    if (!availableTools.some(t => t.name === 'fetch-handle-shape')) {
      return yield* Effect.fail({
        message: `Permission denied: fetch-handle-shape is not in the tool surface for role '${role}'`,
      })
    }
    // L1.3: return schema + redacted sample only — never raw bytes
    const handle = yield* deps.handleRegistry
      .get(handleId)
      .pipe(Effect.mapError(e => ({ message: `handle '${e.handleId}' has been revoked` })))
    const shape = yield* handle
      .fetchShape()
      .pipe(Effect.mapError(e => ({ message: `fetch-shape failed: ${String(e.cause)}` })))
    yield* deps.emitCorroborator('fetch-handle-shape', { handleId, role })
    return { redactedSample: shape.redactedSample, schema: shape.schema }
  })
