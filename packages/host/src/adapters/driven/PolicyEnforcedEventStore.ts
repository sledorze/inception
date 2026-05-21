/**
 * EventStore decorator that enforces the actor-kind allowlist from domain/actorPolicy.ts.
 *
 * Wraps any EventStore layer and rejects appends where the (actor, kind) pair is not
 * in the declared allowlist. The raw adapters (InMemory, SQLite) stay pure and do not
 * need to know about the policy; enforcement is a composition-root concern.
 *
 * The violation is surfaced as an EventStoreError whose cause is an ActorKindViolation
 * instance, keeping the EventStore port's error type stable.
 *
 * Wired in bind.ts wrapping the production SQLite layer.
 * Tests that need to bypass enforcement use the raw adapter directly.
 */
import { Effect, Layer } from 'effect'
import type { Actor } from '../../domain/events.ts'
import { ActorKindViolation, checkActorKind } from '../../domain/actorPolicy.ts'
import { EventStore, EventStoreError } from '../../ports/driven/EventStore.ts'

export const PolicyEnforcedEventStore = {
  layer: Layer.effect(
    EventStore,
    Effect.gen(function* () {
      const inner = yield* EventStore
      return EventStore.of({
        append: event => {
          if (!checkActorKind(event.actor as Actor, event.kind)) {
            return Effect.fail(
              new EventStoreError({
                cause: new ActorKindViolation({ actor: event.actor, kind: event.kind }),
              }),
            )
          }
          return inner.append(event)
        },
        query: filter => inner.query(filter),
        replay: (fromId, onEvent) => inner.replay(fromId, onEvent),
      })
    }),
  ),
}
