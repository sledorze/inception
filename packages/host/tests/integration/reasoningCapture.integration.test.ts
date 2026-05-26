/**
 * Acceptance test — reasoning_content storage (RED → GREEN).
 *
 * Verifies that OpenAiCompatLlmProvider persists a LlmReasoningCaptured event
 * to the EventStore whenever a response contains `reasoning_content`.
 *
 * Before the fix: only the reasoning token count is stored (reasoningTokens in
 * LlmCallCompleted); the actual reasoning text is discarded after P7 promotion.
 * After the fix: a LlmReasoningCaptured event carries the full text + model name.
 */
import { Effect, Layer, Schema } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { OpenAiCompatLlmProvider } from '../../src/adapters/driven/OpenAiCompatLlmProvider.ts'
import { StaticLlmRouter } from '../../src/adapters/driven/StaticLlmRouter.ts'
import { EventKind, LlmReasoningCapturedPayload } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { startFakeLmstudio } from '../helpers/fakeLmstudioServer.ts'

const FIXTURE = `${import.meta.dirname}/../fixtures/lmstudio/round-stop-reasoning-only.json`

layer(InMemoryEventStore.layer)('LlmReasoningCaptured — reasoning text persisted to EventStore', it => {
  it.effect('emits LlmReasoningCaptured event with full reasoning text when response contains reasoning_content', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const fake = yield* Effect.promise(() => startFakeLmstudio([FIXTURE]))

      yield* LanguageModel.generateText({ prompt: 'Explain.' }).pipe(
        Effect.provide(
          OpenAiCompatLlmProvider.layer({ baseUrl: fake.baseUrl, model: 'stub' }).pipe(
            Layer.provide(StaticLlmRouter.layer),
          ),
        ),
        Effect.ignore,
      )

      yield* Effect.promise(() => fake.close())

      const events = yield* store.query({ kind: [EventKind.LlmReasoningCaptured] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)

      const payload = yield* Schema.decodeUnknownEffect(LlmReasoningCapturedPayload)(events[0]!.payload).pipe(
        Effect.orDie,
      )
      expect(payload.reasoningText).toContain('synthetic-001 fixture')
      expect(payload.model).toBe('stub')
    }),
  )
})
