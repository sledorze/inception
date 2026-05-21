/**
 * Application services: track TODO item state transitions as typed events.
 *
 * completeTodoItem — emits TodoItemCompleted (actor: claude) + updates TODO.md
 * startTodoItem    — emits TodoItemStarted (actor: claude)  + updates TODO.md
 *
 * Both are actor-policy–enforced via PolicyEnforcedEventStore at the composition root.
 * docs/TODO.md is maintained as a file view; EventStore holds the audit trail.
 */
import { DateTime, Effect, FileSystem } from 'effect'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { updateTodoStatus } from '../domain/workItemHelpers.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export interface CompleteTodoItemInput {
  readonly todoId: string
  readonly phase: string
  readonly title: string
  readonly commitRef: string | null
  // Optional: when provided, TODO.md is updated in place. Omit in tests that only verify EventStore.
  readonly repoRoot?: string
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

  if (input.repoRoot !== undefined) {
    const fs = yield* FileSystem.FileSystem
    const todoMdPath = `${input.repoRoot}/docs/TODO.md`
    const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
    const updated = updateTodoStatus(content, input.todoId, 'done')
    if (updated !== content) {
      yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)
    }
  }
})

export interface StartTodoItemInput {
  readonly todoId: string
  readonly phase: string
  readonly title: string
  // Optional: when provided, TODO.md is updated in place. Omit in tests that only verify EventStore.
  readonly repoRoot?: string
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

  if (input.repoRoot !== undefined) {
    const fs = yield* FileSystem.FileSystem
    const todoMdPath = `${input.repoRoot}/docs/TODO.md`
    const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
    const updated = updateTodoStatus(content, input.todoId, 'in-progress')
    if (updated !== content) {
      yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)
    }
  }
})
