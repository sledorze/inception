/**
 * Idle cycle trigger (S4, L3.4).
 *
 * Emits an IdleTick event to signal the start of a scheduled self-improvement window.
 * The event is the authoritative record that an idle window occurred; budget tracking
 * and goal submission are managed by the caller.
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export const triggerIdleCycle = Effect.fn('application.triggerIdleCycle')(function* (sessionId: string) {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId
  const correlationId = yield* CurrentCorrelationId

  const stored = yield* store
    .append({
      actor: 'host',
      correlationId,
      kind: EventKind.IdleTick,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { budget: { mutations: 0, tokens: 0 }, sessionId },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S4',
      tenantId,
    })
    .pipe(Effect.orDie)

  return { eventId: stored.contentHash, sessionId }
})
