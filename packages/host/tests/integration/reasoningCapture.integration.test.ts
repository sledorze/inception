/**
 * Acceptance tests — reasoning_content storage + session ID threading.
 *
 * 1. Event payload: LlmReasoningCaptured carries full reasoning text + model.
 * 2. Default session ID: when no CurrentSessionId is in scope the event lands
 *    under untracedSessionId (never pollutes a real session's query).
 * 3. Session ID threading: when CurrentSessionId is provided via Effect.provideService
 *    (as submitGoal / respondToGoal / runJudgementStep do), the event is stored
 *    under that session ID and is retrievable by sessionId query.
 */
import { Effect, Layer, Schema } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { OpenAiCompatLlmProvider } from '../../src/adapters/driven/OpenAiCompatLlmProvider.ts'
import { StaticLlmRouter } from '../../src/adapters/driven/StaticLlmRouter.ts'
import { EventKind, LlmReasoningCapturedPayload } from '../../src/domain/events.ts'
import { makeSessionId, untracedSessionId } from '../../src/domain/ids.ts'
import { CurrentSessionId } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { startFakeLmstudio } from '../helpers/fakeLmstudioServer.ts'

const FIXTURE = `${import.meta.dirname}/../fixtures/lmstudio/round-stop-reasoning-only.json`

const callLlm = (baseUrl: string) =>
  LanguageModel.generateText({ prompt: 'Explain.' }).pipe(
    Effect.provide(
      OpenAiCompatLlmProvider.layer({ baseUrl, model: 'stub' }).pipe(Layer.provide(StaticLlmRouter.layer)),
    ),
    Effect.ignore,
  )

// Tests 1 & 2 share a store (both exercise the untracedSessionId default).
layer(InMemoryEventStore.layer)('LlmReasoningCaptured — payload and default session ID', it => {
  it.effect('emits event with full reasoning text and model name', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const fake = yield* Effect.promise(() => startFakeLmstudio([FIXTURE]))
      yield* callLlm(fake.baseUrl)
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

  it.effect('defaults to untracedSessionId when no CurrentSessionId is in scope', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const fake = yield* Effect.promise(() => startFakeLmstudio([FIXTURE]))
      yield* callLlm(fake.baseUrl)
      yield* Effect.promise(() => fake.close())

      const events = yield* store
        .query({ kind: [EventKind.LlmReasoningCaptured], sessionId: untracedSessionId })
        .pipe(Effect.orDie)
      // Both this test and the previous one share the store; at least one event is expected.
      expect(events.length).toBeGreaterThanOrEqual(1)
      expect(events.every(e => e.sessionId === untracedSessionId)).toBe(true)
    }),
  )
})

// Test 3 needs an isolated store to assert 0 untraced events.
layer(InMemoryEventStore.layer)('LlmReasoningCaptured — CurrentSessionId threading', it => {
  it.effect('stores event under caller-provided session ID and not under untracedSessionId', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const fake = yield* Effect.promise(() => startFakeLmstudio([FIXTURE]))
      const targetSession = makeSessionId('my-session-42')

      yield* callLlm(fake.baseUrl).pipe(Effect.provideService(CurrentSessionId, targetSession))
      yield* Effect.promise(() => fake.close())

      // Must appear under the provided session ID.
      const bySession = yield* store
        .query({ kind: [EventKind.LlmReasoningCaptured], sessionId: targetSession })
        .pipe(Effect.orDie)
      expect(bySession).toHaveLength(1)

      // Must NOT appear under untracedSessionId — confirming the threading prevents pollution.
      const byUntraced = yield* store
        .query({ kind: [EventKind.LlmReasoningCaptured], sessionId: untracedSessionId })
        .pipe(Effect.orDie)
      expect(byUntraced).toHaveLength(0)
    }),
  )
})
