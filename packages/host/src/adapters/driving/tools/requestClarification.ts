import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../domain/tracing.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'
import { checkPolicy } from './helpers/checkPolicy.ts'
import { emitCorroborator } from './helpers/emitCorroborator.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const RequestClarificationTool = Tool.make('request-clarification', {
  description: 'Asks the User a clarifying question before proceeding. Use when the goal is ambiguous.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ question: Schema.String }),
  success: Schema.Struct({ status: Schema.Literal('pending') }),
})

export const requestClarificationHandler = Effect.fn('GeorgesToolkit.requestClarification')(function* ({
  question,
}: {
  question: string
}) {
  yield* checkPolicy('request-clarification')
  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  yield* store
    .append({
      actor: 'georges',
      correlationId,
      kind: EventKind.ClarifyRequested,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { question },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S8',
      tenantId,
    })
    .pipe(Effect.orDie)
  yield* emitCorroborator('request-clarification', { question })
  return { status: 'pending' as const }
})
