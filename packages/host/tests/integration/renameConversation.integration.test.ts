/**
 * Integration test for application/renameConversation.ts (S6).
 *
 * Verifies: renameConversation emits ConversationRenamed with actor:'user',
 * the new title, and prevTitle from the latest prior title event.
 *
 * Law: §9 actor taxonomy (actor='user' on ConversationRenamed).
 */
import { Effect } from 'effect'
import { expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { renameConversation } from '../../src/application/renameConversation.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

layer(InMemoryEventStore.layer)('renameConversation — event chain', it => {
  it.effect('emits ConversationRenamed with actor:user and prevTitle from ConversationTitled', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* store.append({
        actor: 'host',
        correlationId: 'c1',
        kind: EventKind.ConversationTitled,
        occurredAt: '2024-01-01T00:00:01.000Z',
        payload: { sessionId: 's1', source: 'llm', title: 'Original inferred title' },
        schemaV: 1,
        sessionId: 's1',
        storyRef: 'S6',
      })

      yield* renameConversation('s1', 'User-chosen title')

      const events = yield* store.query({ sessionId: 's1' }).pipe(Effect.orDie)
      const renamed = events.find(e => e.kind === EventKind.ConversationRenamed)

      expect(renamed).toBeDefined()
      expect(renamed?.actor).toBe('user')
      const payload = renamed?.payload as { title: string; prevTitle: string; sessionId: string }
      expect(payload.title).toBe('User-chosen title')
      expect(payload.prevTitle).toBe('Original inferred title')
      expect(payload.sessionId).toBe('s1')
    }),
  )

  it.effect('prevTitle is empty string when no prior title event exists', () =>
    Effect.gen(function* () {
      yield* renameConversation('s2', 'First user title')

      const store = yield* EventStore
      const events = yield* store.query({ sessionId: 's2' }).pipe(Effect.orDie)
      const renamed = events.find(e => e.kind === EventKind.ConversationRenamed)

      expect(renamed).toBeDefined()
      const payload = renamed?.payload as { title: string; prevTitle: string }
      expect(payload.title).toBe('First user title')
      expect(payload.prevTitle).toBe('')
    }),
  )

  it.effect('prevTitle reflects the most recent rename when chained', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* store.append({
        actor: 'host',
        correlationId: 'c2',
        kind: EventKind.ConversationTitled,
        occurredAt: '2024-01-01T00:00:01.000Z',
        payload: { sessionId: 's3', source: 'llm', title: 'Inferred' },
        schemaV: 1,
        sessionId: 's3',
        storyRef: 'S6',
      })
      yield* renameConversation('s3', 'First rename')
      yield* renameConversation('s3', 'Second rename')

      const events = yield* store.query({ sessionId: 's3' }).pipe(Effect.orDie)
      const renames = events.filter(e => e.kind === EventKind.ConversationRenamed)
      expect(renames).toHaveLength(2)
      const last = renames[renames.length - 1]
      const payload = last?.payload as { title: string; prevTitle: string }
      expect(payload.title).toBe('Second rename')
      expect(payload.prevTitle).toBe('First rename')
    }),
  )
})
