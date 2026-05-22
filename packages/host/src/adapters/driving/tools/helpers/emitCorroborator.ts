/**
 * L1.8 corroboration emitter. Every tool call emits a `ToolResultObserved`
 * event tagged with the current correlation/tenant IDs. Captured once at
 * layer build time and passed via `ToolHandlerDeps.emitCorroborator`.
 */
import { type Context, DateTime, Effect } from 'effect'
import { EventKind } from '../../../../domain/events.ts'
import { bootstrapSessionId } from '../../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../../domain/tracing.ts'
import type { EventStore } from '../../../../ports/driven/EventStore.ts'

export const makeEmitCorroborator =
  (store: Context.Service.Shape<typeof EventStore>) =>
  (toolName: string, payload: Record<string, unknown>): Effect.Effect<void> =>
    Effect.gen(function* () {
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
