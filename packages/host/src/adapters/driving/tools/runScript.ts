import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId, HandleId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../domain/tracing.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const RunScriptTool = Tool.make('run-script', {
  description:
    'Submits a script to the sandbox against a data handle. Returns aggregate only — never raw data bytes (L1.3).',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ handleId: HandleId, role: Schema.String, script: Schema.String }),
  success: Schema.Struct({
    bitsConsumed: Schema.Number,
    exitCode: Schema.Number,
    stdoutHash: Schema.String,
    summary: Schema.String,
  }),
})

export const makeRunScriptHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'registry' | 'handleRegistry' | 'store' | 'emitCorroborator'>,
) =>
  Effect.fn('GeorgesToolkit.runScript')(function* ({
    handleId,
    role,
    script,
  }: {
    handleId: HandleId
    role: string
    script: string
  }) {
    yield* deps.checkPolicy('run-script')
    // L2.2: only Implementer may run scripts
    const availableTools = yield* deps.registry.listTools(role)
    if (!availableTools.some(t => t.name === 'run-script')) {
      return yield* Effect.fail({
        message: `Permission denied: run-script is not in the tool surface for role '${role}'`,
      })
    }
    // L1.3: resolve handle, run script, return aggregate only — never raw bytes
    const handle = yield* deps.handleRegistry
      .get(handleId)
      .pipe(Effect.mapError(e => ({ message: `handle '${e.handleId}' has been revoked` })))
    const aggregate = yield* handle.runScript(script).pipe(
      Effect.catchTags({
        '@app/host/DataHandleError': e => Effect.fail({ message: `data handle error: ${String(e.cause)}` }),
        '@app/host/HandleExhausted': e =>
          Effect.fail({ message: `handle '${e.handleId}' budget exhausted (${e.bitsConsumed} bits consumed)` }),
        '@app/host/HandleRevoked': e => Effect.fail({ message: `handle '${e.handleId}' has been revoked` }),
        '@app/host/SensitivityViolation': e =>
          Effect.fail({ message: `sensitivity violation: declared ${e.declared} > max ${e.max} (${e.norm})` }),
      }),
    )
    const correlationId = yield* CurrentCorrelationId
    const tenantId = yield* CurrentTenantId
    yield* deps.store
      .append({
        actor: 'host',
        correlationId,
        kind: EventKind.ScriptExecuted,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          exitCode: aggregate.exitCode,
          handleId,
          role,
          script,
          summary: aggregate.summary,
        },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'S1',
        tenantId,
      })
      .pipe(Effect.orDie)
    yield* deps.emitCorroborator('run-script', { handleId, role })
    return {
      bitsConsumed: aggregate.bitsConsumed,
      exitCode: aggregate.exitCode,
      stdoutHash: aggregate.stdoutHash,
      summary: aggregate.summary,
    }
  })
