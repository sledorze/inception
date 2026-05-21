import { DateTime, Effect, FileSystem } from 'effect'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import { type TodoStatus } from '../domain/workItemHelpers.ts'
import { ContentStore } from '../ports/driven/ContentStore.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export interface OpenTodoItemInput {
  readonly todoId: string // e.g. '18.1'
  readonly phase: string // e.g. '18 — MCP-first PAIN/TODO management'
  readonly title: string
  readonly status: TodoStatus
  readonly body?: string // optional extended description stored in ContentStore
  readonly repoRoot: string
}

export const openTodoItem = Effect.fn('Application.openTodoItem')(function* (input: OpenTodoItemInput) {
  let bodyRef: string | undefined
  if (input.body !== undefined && input.body.length > 0) {
    const contentStore = yield* ContentStore
    bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)
  }

  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId

  yield* store
    .append({
      actor: 'claude',
      correlationId,
      kind: EventKind.TodoItemOpened,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        ...(bodyRef !== undefined && { bodyRef }),
        phase: input.phase,
        status: input.status,
        title: input.title,
        todoId: input.todoId,
      },
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'TODO',
      tenantId,
    })
    .pipe(Effect.orDie)

  // Append to TODO.md under the appropriate phase section (file is maintained as a view).
  const fs = yield* FileSystem.FileSystem
  const todoMdPath = `${input.repoRoot}/docs/TODO.md`
  const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
  const newLine = `- [${input.status}] **${input.todoId}** ${input.title}`
  const phaseHeader = `## Phase ${input.phase}`

  let updated: string
  const phaseIdx = content.indexOf(phaseHeader)
  if (phaseIdx !== -1) {
    // Find the end of this phase section (next ## heading or EOF).
    const afterPhase = content.indexOf('\n## ', phaseIdx + 1)
    const insertAt = afterPhase === -1 ? content.length : afterPhase
    updated = `${content.slice(0, insertAt).trimEnd()}\n${newLine}\n${content.slice(insertAt)}`
  } else {
    // Phase not found — append a new section at the end.
    updated = `${content.trimEnd()}\n\n${phaseHeader}\n\n${newLine}\n`
  }

  yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)

  return { todoId: input.todoId }
})
