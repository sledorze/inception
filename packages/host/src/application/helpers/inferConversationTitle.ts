/**
 * Infers a short title for a conversation from the first user goal and AI response.
 *
 * Fires a single LanguageModel.generateText call (no toolkit, no tools) and appends
 * ConversationTitled. Idempotent: bails immediately if ConversationTitled already exists
 * for the session (handles re-entrancy when the fork races a second goal submission).
 *
 * Intended to be called via Effect.forkDetach — callers must handle/swallow failures.
 */
import { DateTime, Duration, Effect } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { EventKind } from '../../domain/events.ts'
import type { CorrelationId, SessionId } from '../../domain/ids.ts'
import { CurrentTenantId } from '../../domain/tracing.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'

export const inferConversationTitle = Effect.fn('application.inferConversationTitle')(function* (input: {
  readonly sessionId: SessionId
  readonly correlationId: CorrelationId
  readonly goal: string
  readonly response: string
}) {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId

  const existing = yield* store.query({ sessionId: input.sessionId }).pipe(Effect.orDie)
  if (existing.some(e => e.kind === EventKind.ConversationTitled)) {
    return
  }

  const promptText = [
    'Write a concise 3-6 word title for this conversation.',
    'No quotes. No trailing period. Output only the title.',
    '',
    `User: ${input.goal}`,
    `Assistant: ${input.response}`,
  ].join('\n')

  const title = yield* LanguageModel.generateText({
    prompt: [{ content: [{ text: promptText, type: 'text' }], role: 'user' }] as Parameters<
      typeof LanguageModel.generateText
    >[0]['prompt'],
  }).pipe(
    Effect.map(r => r.text.trim().slice(0, 80)),
    Effect.timeout(Duration.seconds(20)),
  )

  yield* store
    .append({
      actor: 'host',
      correlationId: input.correlationId,
      kind: EventKind.ConversationTitled,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { sessionId: input.sessionId, source: 'llm', title },
      schemaV: 1,
      sessionId: input.sessionId,
      storyRef: 'S6',
      tenantId,
    })
    .pipe(Effect.orDie)
})
