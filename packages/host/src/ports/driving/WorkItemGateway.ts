import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { TodoStatus } from '../../domain/workItemHelpers.ts'

export interface OpenPainItemInput {
  readonly body: string
  readonly painId: string
  readonly severity: string
  readonly title: string
}

export interface ClosePainItemInput {
  readonly body: string
  readonly closureType: 'fixed' | 'vocabulary-alignment' | 'closed-not-a-bug' | 'superseded-by'
  readonly commitRef: string
  readonly painId: string
  readonly severity: 'P0' | 'P1' | 'P2' | 'P3'
  readonly testPath: string | null
}

export interface OpenTodoItemInput {
  readonly body?: string
  readonly phase: string
  readonly status: TodoStatus
  readonly title: string
  readonly todoId: string
}

export interface StartTodoItemInput {
  readonly phase: string
  readonly title: string
  readonly todoId: string
}

export interface CompleteTodoItemInput {
  readonly commitRef: string | null
  readonly phase: string
  readonly title: string
  readonly todoId: string
}

export interface DefinePainTagInput {
  readonly tagId: string
  readonly name: string
  readonly color: string
  readonly meaning: string
}

export interface TagPainItemInput {
  readonly painId: string
  readonly tagId: string
}

export const WorkItemGatewayErrorTag = '@app/host/WorkItemGatewayError' as const

export class WorkItemGatewayError extends Schema.TaggedErrorClass<WorkItemGatewayError>()(WorkItemGatewayErrorTag, {
  reason: Schema.String,
}) {}

export class WorkItemGateway extends Context.Service<
  WorkItemGateway,
  {
    readonly closePainItem: (input: ClosePainItemInput) => Effect.Effect<void, WorkItemGatewayError>
    readonly completeTodoItem: (input: CompleteTodoItemInput) => Effect.Effect<void, WorkItemGatewayError>
    readonly definePainTag: (input: DefinePainTagInput) => Effect.Effect<void, WorkItemGatewayError>
    readonly openPainItem: (
      input: OpenPainItemInput,
    ) => Effect.Effect<{ bodyRef: string; painId: string }, WorkItemGatewayError>
    readonly openTodoItem: (input: OpenTodoItemInput) => Effect.Effect<{ todoId: string }, WorkItemGatewayError>
    readonly startTodoItem: (input: StartTodoItemInput) => Effect.Effect<void, WorkItemGatewayError>
    readonly tagPainItem: (input: TagPainItemInput) => Effect.Effect<void, WorkItemGatewayError>
    readonly untagPainItem: (input: TagPainItemInput) => Effect.Effect<void, WorkItemGatewayError>
  }
>()('@app/host/ports/driving/WorkItemGateway') {}
