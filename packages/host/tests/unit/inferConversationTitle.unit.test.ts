/**
 * Unit test for inferConversationTitle — idempotency guard only.
 *
 * The LLM is stubbed with Effect.die so any accidental call fails loudly.
 * The full flow (LLM called → ConversationTitled appended) is covered in
 * tests/integration/conversationTitle.integration.test.ts.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer, Stream } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { inferConversationTitle } from '../../src/application/helpers/inferConversationTitle.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

// Stub layer: if generateText is called the test dies with a clear message.
const llmDieLayer = Layer.effect(
  LanguageModel.LanguageModel,
  LanguageModel.make({
    generateText: () => Effect.die('LLM must NOT be called when ConversationTitled already exists'),
    streamText: () => Stream.die('LLM must NOT be called'),
  }),
)

const TestLayer = Layer.mergeAll(InMemoryEventStore.layer, llmDieLayer)

describe('inferConversationTitle', () => {
  it.effect('is a no-op when ConversationTitled already exists for the session', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      // Pre-seed an existing title event.
      yield* store.append({
        actor: 'host',
        correlationId: 'c1',
        kind: EventKind.ConversationTitled,
        occurredAt: '2024-01-01T00:00:01.000Z',
        payload: { sessionId: 's1', source: 'llm', title: 'Existing title' },
        schemaV: 1,
        sessionId: 's1',
        storyRef: 'S6',
      })

      // Call again — must bail before touching the LLM.
      yield* inferConversationTitle({ correlationId: 'c2', goal: 'hello', response: 'world', sessionId: 's1' })

      const events = yield* store.query({ sessionId: 's1' }).pipe(Effect.orDie)
      const titled = events.filter(e => e.kind === EventKind.ConversationTitled)
      // Exactly one — no duplicate appended.
      expect(titled).toHaveLength(1)
    }).pipe(Effect.provide(TestLayer)),
  )
})
