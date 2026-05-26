/**
 * Acceptance test for P-auth-singleton-session.
 *
 * Two sequential logins must produce distinct sessionIds in their Authenticated events.
 * Before the fix, both events had sessionId === 'auth' (a singleton sentinel, not a UUID).
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { FakeAuthGateway } from '../../src/adapters/driving/FakeAuthGateway.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { login } from '../../src/application/login.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const fakeCreds = [{ password: 'pass', role: 'admin' as const, username: 'alice' }]

// login() requires both AuthGateway and EventStore; FakeAuthGateway also requires EventStore.
// Layer.merge deduplicates storeLayer so both share the same in-memory instance.
const storeLayer = InMemoryEventStore.layer
const testLayer = Layer.merge(FakeAuthGateway.layer(fakeCreds).pipe(Layer.provide(storeLayer)), storeLayer)

describe('login — P-auth-singleton-session', () => {
  it.effect('two sequential logins emit Authenticated events with distinct sessionIds', () =>
    Effect.gen(function* () {
      yield* login('alice', 'pass')
      yield* login('alice', 'pass')

      const store = yield* EventStore
      const events = yield* store.query({})
      const authEvents = events.filter(e => e.kind === EventKind.Authenticated)

      expect(authEvents).toHaveLength(2)
      const [first, second] = authEvents
      expect(first?.sessionId).not.toBe(second?.sessionId)
      expect(first?.sessionId).toMatch(/^[\da-f-]{36}$/u)
      expect(second?.sessionId).toMatch(/^[\da-f-]{36}$/u)
    }).pipe(Effect.provide(testLayer)),
  )
})
