import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../domain/tracing.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'
import { ToolRegistry } from '../../../ports/driven/ToolRegistry.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

// L2.6: manifest fields required for a capability proposal.
const CapabilityManifestSchema = Schema.Struct({
  description: Schema.String,
  name: Schema.String,
  scope: Schema.Union([Schema.Literal('capability'), Schema.Literal('role'), Schema.Literal('workflow')]),
  version: Schema.String,
})

export const ProposeCapabilityTool = Tool.make('propose-capability', {
  description:
    'Submits a capability manifest + code + tests for promotion review (L2.6). Returns proposalId on success.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({
    code: Schema.String,
    manifest: Schema.String,
    role: Schema.String,
    tests: Schema.String,
  }),
  success: Schema.Struct({ proposalId: Schema.String }),
})

export const proposeCapabilityHandler = Effect.fn('GeorgesToolkit.proposeCapability')(function* ({
  code,
  manifest: manifestJson,
  role,
  tests,
}: {
  code: string
  manifest: string
  role: string
  tests: string
}) {
  yield* checkPolicy('propose-capability')
  // L2.2: only Implementer may propose capabilities
  const registry = yield* ToolRegistry
  const availableTools = yield* registry.listTools(role)
  if (!availableTools.some(t => t.name === 'propose-capability')) {
    return yield* Effect.fail({
      message: `Permission denied: propose-capability is not in the tool surface for role '${role}'`,
    })
  }
  const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(CapabilityManifestSchema))(
    manifestJson,
  ).pipe(Effect.mapError(e => ({ message: `manifest validation failed: ${String(e)}` })))
  // L2.6: record proposal — Georges proposes, Host witnesses, Claude promotes
  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  const stored = yield* store
    .append({
      actor: 'georges',
      correlationId,
      kind: EventKind.CapabilityProposed,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        code,
        description: manifest.description,
        name: manifest.name,
        scope: [manifest.scope],
        tests,
        version: manifest.version,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S2',
      tenantId,
    })
    .pipe(Effect.orDie)
  yield* emitCorroborator('propose-capability', { role, scope: manifest.scope })
  return { proposalId: stored.contentHash }
})
