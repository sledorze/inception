/**
 * Integration test for application/helpers/inferConversationTitle.ts (S6).
 *
 * Verifies the event chain: inferConversationTitle calls the LLM once and appends
 * ConversationTitled with actor:'host' and the stub title.
 *
 * Tests inferConversationTitle directly (not via submitGoal's forkDetach) to avoid
 * timing coupling. The fork-detach path is exercised by manual E2E.
 *
 * Law: §9 actor taxonomy (actor='host' on ConversationTitled).
 */
import { Effect, Layer } from 'effect'
import { expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { inferConversationTitle } from '../../src/application/helpers/inferConversationTitle.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

const STUB_TITLE = 'Synthetic fixture described well'

const STUB_BODY = JSON.stringify({
  choices: [{ finish_reason: 'stop', index: 0, message: { content: STUB_TITLE, role: 'assistant' } }],
  created: 0,
  id: 'stub',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 4, prompt_tokens: 50, total_tokens: 54 },
})

const llmLayer = makeLlmStubLayer([{ body: STUB_BODY, status: 200 }])

const TestLayer = Layer.mergeAll(InMemoryEventStore.layer, llmLayer)

layer(TestLayer)('inferConversationTitle — event chain', it => {
  it.effect('appends ConversationTitled with actor:host and title from LLM', () =>
    Effect.gen(function* () {
      yield* inferConversationTitle({
        correlationId: 'c1',
        goal: 'Describe the synthetic fixture.',
        response: 'It has two columns: id and value.',
        sessionId: 's1',
      })

      const store = yield* EventStore
      const events = yield* store.query({ sessionId: 's1' }).pipe(Effect.orDie)
      const titled = events.find(e => e.kind === EventKind.ConversationTitled)

      expect(titled).toBeDefined()
      expect(titled?.actor).toBe('host')
      const payload = titled?.payload as { title: string; source: string; sessionId: string }
      expect(payload.title).toBe(STUB_TITLE)
      expect(payload.source).toBe('llm')
      expect(payload.sessionId).toBe('s1')
    }),
  )

  it.effect('does not append a second ConversationTitled on repeat call (idempotent)', () =>
    Effect.gen(function* () {
      // First call — LLM is invoked, title appended.
      yield* inferConversationTitle({
        correlationId: 'c2',
        goal: 'Second session first goal.',
        response: 'Here is a response.',
        sessionId: 's2',
      })
      // Second call on same session — idempotency guard bails before calling LLM.
      yield* inferConversationTitle({
        correlationId: 'c3',
        goal: 'Second turn.',
        response: 'Another response.',
        sessionId: 's2',
      })

      const store = yield* EventStore
      const events = yield* store.query({ sessionId: 's2' }).pipe(Effect.orDie)
      const titled = events.filter(e => e.kind === EventKind.ConversationTitled)
      expect(titled).toHaveLength(1)
    }),
  )
})
