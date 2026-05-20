/**
 * Renames a conversation — emits ConversationRenamed with actor:'user'.
 * prevTitle is populated from the latest ConversationTitled or ConversationRenamed event,
 * or empty string if no title exists yet (user renamed before inference completed).
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../domain/events.ts'
import { nextCorrelationId, type SessionId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export const renameConversation = Effect.fn('application.renameConversation')(function* (
  sessionId: SessionId,
  title: string,
) {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId
  const correlationId = yield* nextCorrelationId

  const events = yield* store.query({ sessionId }).pipe(Effect.orDie)
  const prevTitle = events.reduce<string>((acc, e) => {
    if (e.kind === EventKind.ConversationTitled || e.kind === EventKind.ConversationRenamed) {
      return (e.payload as { title: string }).title
    }
    return acc
  }, '')

  yield* store
    .append({
      actor: 'user',
      correlationId,
      kind: EventKind.ConversationRenamed,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { prevTitle, sessionId, title },
      schemaV: 1,
      sessionId,
      storyRef: 'S6',
      tenantId,
    })
    .pipe(Effect.orDie)
})
