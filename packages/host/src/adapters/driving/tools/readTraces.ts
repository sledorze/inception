import { Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { makeCorrelationId } from '../../../domain/ids.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const ReadTracesTool = Tool.make('read-traces', {
  description:
    'Returns recent event metadata (actor, kind, occurredAt, correlationId) from the event log. ' +
    'Payload bytes are never included (L1.3). Use this to ground working-method improvement proposals in evidence. ' +
    'Pass runId to filter to a specific workflow run.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ limit: Schema.optionalKey(Schema.Number), runId: Schema.optionalKey(Schema.String) }),
  success: Schema.Array(
    Schema.Struct({
      actor: Schema.String,
      correlationId: Schema.String,
      kind: Schema.String,
      occurredAt: Schema.String,
    }),
  ),
})

export const makeReadTracesHandler = (deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'store' | 'emitCorroborator'>) =>
  Effect.fn('GeorgesToolkit.readTraces')(function* ({ limit, runId }: { limit?: number; runId?: string }) {
    yield* deps.checkPolicy('read-traces')
    const query = runId !== undefined ? { correlationId: makeCorrelationId(runId) } : {}
    const events = yield* deps.store.query(query).pipe(Effect.orDie)
    const n = limit ?? 20
    const stripped = events.slice(-n).map(e => ({
      actor: String(e.actor),
      correlationId: String(e.correlationId),
      kind: e.kind,
      occurredAt: e.occurredAt,
    }))
    yield* deps.emitCorroborator('read-traces', { count: stripped.length })
    return stripped
  })
