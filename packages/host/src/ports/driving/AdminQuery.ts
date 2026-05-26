import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { LoopHealth, PainItem, PainTag, TodoItem } from '../../domain/loopHealth.ts'
import type { ObservedEvent, TraceQuery } from './ObservabilityGateway.ts'

export interface TodoActivityEntry {
  readonly eventId: string
  readonly todoId: string
  readonly phase: string
  readonly title: string
  readonly status: 'started' | 'completed'
  readonly commitRef: string | null // null for 'started'
  readonly occurredAt: string // ISO-8601
}

export interface TodoActivityFilter {
  readonly todoId?: string
  readonly status?: 'started' | 'completed'
  readonly since?: string // ISO-8601
  readonly until?: string // ISO-8601
  readonly limit?: number
}

export const AdminQueryErrorTag = '@app/host/AdminQueryError' as const
export class AdminQueryError extends Schema.TaggedErrorClass<AdminQueryError>()(AdminQueryErrorTag, {
  cause: Schema.Defect,
}) {}

export const TodoItemNotFoundTag = '@app/host/TodoItemNotFound' as const
export class TodoItemNotFound extends Schema.TaggedErrorClass<TodoItemNotFound>()(TodoItemNotFoundTag, {
  todoId: Schema.String,
}) {}

export interface TodoItemDetail {
  readonly id: string
  readonly phase: string
  readonly title: string
  readonly status: 'todo' | 'in-progress' | 'done' | 'blocked' | 'parked'
  readonly body: string | null
}

export interface PainArchiveEntry {
  readonly eventId: string
  readonly painId: string
  readonly severity: 'P0' | 'P1' | 'P2' | 'P3'
  readonly closureType: 'fixed' | 'vocabulary-alignment' | 'closed-not-a-bug' | 'superseded-by'
  readonly commitRef: string
  readonly testPath: string | null
  readonly bodyRef: string
  readonly body: string | null // resolved from ContentStore; null if not yet stored
  readonly closedAt: string // ISO-8601
}

export interface PainArchiveFilter {
  readonly painId?: string
  readonly severity?: 'P0' | 'P1' | 'P2' | 'P3'
  readonly closureType?: 'fixed' | 'vocabulary-alignment' | 'closed-not-a-bug' | 'superseded-by'
  readonly since?: string // ISO-8601
  readonly until?: string // ISO-8601
  readonly limit?: number
}

export interface WorkflowRunSummary {
  readonly runId: string
  readonly workflowId: string
  readonly version: number
  readonly status: 'running' | 'completed' | 'failed' | 'cancelled'
  readonly startedAt: string // ISO-8601
  readonly durationMs?: number
  readonly stepCount?: number
  readonly error?: string
  readonly failedStepId?: string
}

export class AdminQuery extends Context.Service<
  AdminQuery,
  {
    readonly listPainTags: () => Effect.Effect<readonly PainTag[], AdminQueryError>
    readonly listWorkflowRuns: () => Effect.Effect<readonly WorkflowRunSummary[], AdminQueryError>
    readonly metrics: () => Effect.Effect<LoopHealth, AdminQueryError>
    readonly pain: () => Effect.Effect<readonly PainItem[], AdminQueryError>
    readonly painArchive: (filter?: PainArchiveFilter) => Effect.Effect<readonly PainArchiveEntry[], AdminQueryError>
    readonly todoActivity: (filter?: TodoActivityFilter) => Effect.Effect<readonly TodoActivityEntry[], AdminQueryError>
    readonly trace: (q: TraceQuery) => Effect.Effect<readonly ObservedEvent[], AdminQueryError>
    readonly work: () => Effect.Effect<readonly TodoItem[], AdminQueryError>
    readonly workItem: (id: string) => Effect.Effect<TodoItemDetail, AdminQueryError | TodoItemNotFound>
  }
>()('@app/host/ports/driving/AdminQuery') {}
