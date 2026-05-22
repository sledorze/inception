import { DateTime, Effect, Layer } from 'effect'
import { EventKind } from '../../domain/events.ts'
import { bootstrapSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { toEventSeverity } from '../../domain/workItemHelpers.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import {
  WorkItemGateway,
  type ClosePainItemInput,
  type CompleteTodoItemInput,
  type OpenPainItemInput,
  type OpenTodoItemInput,
  type StartTodoItemInput,
} from '../../ports/driving/WorkItemGateway.ts'

export const EventStoreWorkItemGateway = {
  layer: Layer.effect(
    WorkItemGateway,
    Effect.gen(function* () {
      const store = yield* EventStore
      const contentStore = yield* ContentStore

      return WorkItemGateway.of({
        closePainItem: Effect.fn('EventStoreWorkItemGateway.closePainItem')(function* (input: ClosePainItemInput) {
          const bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)
          const correlationId = yield* CurrentCorrelationId
          const tenantId = yield* CurrentTenantId
          yield* store
            .append({
              actor: 'claude',
              correlationId,
              kind: EventKind.PainItemArchived,
              occurredAt: DateTime.formatIso(yield* DateTime.now),
              payload: {
                bodyRef,
                closureType: input.closureType,
                commitRef: input.commitRef,
                painId: input.painId,
                severity: input.severity,
                testPath: input.testPath,
              },
              schemaV: 1,
              sessionId: bootstrapSessionId,
              storyRef: 'PAIN',
              tenantId,
            })
            .pipe(Effect.orDie)
        }),

        completeTodoItem: Effect.fn('EventStoreWorkItemGateway.completeTodoItem')(function* (
          input: CompleteTodoItemInput,
        ) {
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
        }),

        openPainItem: Effect.fn('EventStoreWorkItemGateway.openPainItem')(function* (input: OpenPainItemInput) {
          const bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)
          const correlationId = yield* CurrentCorrelationId
          const tenantId = yield* CurrentTenantId
          yield* store
            .append({
              actor: 'claude',
              correlationId,
              kind: EventKind.PainItemOpened,
              occurredAt: DateTime.formatIso(yield* DateTime.now),
              payload: {
                bodyRef,
                painId: input.painId,
                severity: toEventSeverity(input.severity),
                title: input.title,
              },
              schemaV: 1,
              sessionId: bootstrapSessionId,
              storyRef: 'PAIN',
              tenantId,
            })
            .pipe(Effect.orDie)
          return { bodyRef, painId: input.painId }
        }),

        openTodoItem: Effect.fn('EventStoreWorkItemGateway.openTodoItem')(function* (input: OpenTodoItemInput) {
          let bodyRef: string | undefined
          if (input.body !== undefined && input.body.length > 0) {
            bodyRef = yield* contentStore.put(new TextEncoder().encode(input.body)).pipe(Effect.orDie)
          }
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
          return { todoId: input.todoId }
        }),

        startTodoItem: Effect.fn('EventStoreWorkItemGateway.startTodoItem')(function* (input: StartTodoItemInput) {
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
        }),
      })
    }),
  ),
}
