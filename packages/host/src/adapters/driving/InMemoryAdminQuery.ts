import { Effect, Layer } from 'effect'
import type { LoopHealth, PainItem, PainTag, TodoItem } from '../../domain/loopHealth.ts'
import { AdminQuery, TodoItemNotFound } from '../../ports/driving/AdminQuery.ts'
import type { PainArchiveEntry, TodoActivityEntry, TodoItemDetail } from '../../ports/driving/AdminQuery.ts'
import type { ObservedEvent, TraceQuery } from '../../ports/driving/ObservabilityGateway.ts'

export interface InMemoryAdminQuerySeed {
  readonly archive?: readonly PainArchiveEntry[]
  readonly events?: readonly ObservedEvent[]
  readonly health?: LoopHealth
  readonly pain?: readonly PainItem[]
  readonly painTags?: readonly PainTag[]
  readonly todoActivity?: readonly TodoActivityEntry[]
  readonly work?: readonly TodoItem[]
  readonly workItemDetail?: Readonly<Record<string, TodoItemDetail>>
}

const defaultHealth: LoopHealth = {
  archivedPainItems: 0,
  doneTodoItems: 0,
  eventCount: 0,
  openPainItems: 0,
  openTodoItems: 0,
}

export const InMemoryAdminQuery = {
  layer: (seed: InMemoryAdminQuerySeed = {}) =>
    Layer.succeed(
      AdminQuery,
      AdminQuery.of({
        listPainTags: () => Effect.succeed(seed.painTags ?? []),
        listWorkflowRuns: () => Effect.succeed([]),
        metrics: () => Effect.succeed(seed.health ?? defaultHealth),
        pain: () => Effect.succeed(seed.pain ?? []),
        painArchive: () => Effect.succeed(seed.archive ?? []),
        todoActivity: () => Effect.succeed(seed.todoActivity ?? []),
        trace: (_q: TraceQuery) => Effect.succeed(seed.events ?? []),
        work: () => Effect.succeed(seed.work ?? []),
        workItem: (id: string) => {
          const detail = seed.workItemDetail?.[id]
          return detail !== undefined ? Effect.succeed(detail) : Effect.fail(new TodoItemNotFound({ todoId: id }))
        },
      }),
    ),
}
