import { DateTime, Effect, Schema } from 'effect'
import { Tool } from 'effect/unstable/ai'
import { EventKind } from '../../../domain/events.ts'
import { bootstrapSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../domain/tracing.ts'
import type { ToolHandlerDeps } from './helpers/deps.ts'

const WorkspaceFailureSchema = Schema.Struct({ message: Schema.String })

export const RequestClarificationTool = Tool.make('request-clarification', {
  description: 'Asks the User a clarifying question before proceeding. Use when the goal is ambiguous.',
  failure: WorkspaceFailureSchema,
  failureMode: 'return',
  parameters: Schema.Struct({ question: Schema.String }),
  success: Schema.Struct({ status: Schema.Literal('pending') }),
})

export const makeRequestClarificationHandler = (
  deps: Pick<ToolHandlerDeps, 'checkPolicy' | 'store' | 'emitCorroborator'>,
) =>
  Effect.fn('GeorgesToolkit.requestClarification')(function* ({ question }: { question: string }) {
    yield* deps.checkPolicy('request-clarification')
    const correlationId = yield* CurrentCorrelationId
    const tenantId = yield* CurrentTenantId
    yield* deps.store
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
    yield* deps.emitCorroborator('request-clarification', { question })
    return { status: 'pending' as const }
  })
