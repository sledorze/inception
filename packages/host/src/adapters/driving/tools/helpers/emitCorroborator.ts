/**
 * L1.8 corroboration emitter. Yields `EventStore` plus the per-fiber
 * `CurrentCorrelationId` / `CurrentTenantId` references; emits a
 * `ToolResultObserved` event tagged with both.
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../../../../domain/events.ts'
import { bootstrapSessionId } from '../../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../../domain/tracing.ts'
import { EventStore } from '../../../../ports/driven/EventStore.ts'

export const emitCorroborator = (
  toolName: string,
  payload: Record<string, unknown>,
): Effect.Effect<void, never, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const correlationId = yield* CurrentCorrelationId
    const tenantId = yield* CurrentTenantId
    yield* store
      .append({
        actor: 'host',
        correlationId,
        kind: EventKind.ToolResultObserved,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { ...payload, toolName },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'S1',
        tenantId,
      })
      .pipe(Effect.orDie)
  })
