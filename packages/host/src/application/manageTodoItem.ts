/**
 * Application services: track TODO item state transitions as typed events.
 *
 * completeTodoItem — emits TodoItemCompleted (actor: claude)
 * startTodoItem    — emits TodoItemStarted (actor: claude)
 *
 * Both are actor-policy–enforced via PolicyEnforcedEventStore at the composition root.
 * docs/TODO.md remains the canonical task list; these events provide the auditable history.
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export interface CompleteTodoItemInput {
  readonly todoId: string
  readonly phase: string
  readonly title: string
  readonly commitRef: string | null
}

export const completeTodoItem = Effect.fn('Application.completeTodoItem')(function* (input: CompleteTodoItemInput) {
  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  yield* store
    .append({
      actor: 'claude',
      correlationId,
      kind: EventKind.TodoItemCompleted,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        commitRef: input.commitRef,
        phase: input.phase,
        title: input.title,
        todoId: input.todoId,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'TODO',
      tenantId,
    })
    .pipe(Effect.orDie)
})

export interface StartTodoItemInput {
  readonly todoId: string
  readonly phase: string
  readonly title: string
}

export const startTodoItem = Effect.fn('Application.startTodoItem')(function* (input: StartTodoItemInput) {
  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  yield* store
    .append({
      actor: 'claude',
      correlationId,
      kind: EventKind.TodoItemStarted,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        phase: input.phase,
        title: input.title,
        todoId: input.todoId,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'TODO',
      tenantId,
    })
    .pipe(Effect.orDie)
})
