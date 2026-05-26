import { DateTime, Effect, FileSystem, Layer } from 'effect'
import { EventKind } from '../../domain/events.ts'
import { bootstrapSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { toEventSeverity } from '../../domain/workItemHelpers.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import {
  WorkItemGateway,
  WorkItemGatewayError,
  type ClosePainItemInput,
  type CompleteTodoItemInput,
  type DefinePainTagInput,
  type OpenPainItemInput,
  type OpenTodoItemInput,
  type StartTodoItemInput,
  type TagPainItemInput,
} from '../../ports/driving/WorkItemGateway.ts'

const encoder = new TextEncoder()

export const EventStoreWorkItemGateway = {
  // `repoRoot` is needed only for the testPath-exists guard on closePainItem(fixed).
  // The gateway still emits events as its sole side-effect — no MD files are written.
  layer: (repoRoot: string) =>
    Layer.effect(
      WorkItemGateway,
      Effect.gen(function* () {
        const store = yield* EventStore
        const contentStore = yield* ContentStore
        const fs = yield* FileSystem.FileSystem

        return WorkItemGateway.of({
          closePainItem: Effect.fn('EventStoreWorkItemGateway.closePainItem')(function* (input: ClosePainItemInput) {
            // L2.14 policy: closureType 'fixed' MUST cite an acceptance test that exists
            // on disk. Validated at the gateway boundary so MCP callers fail fast.
            if (input.closureType === 'fixed') {
              if (input.testPath === null) {
                return yield* new WorkItemGatewayError({ reason: "closureType 'fixed' requires a non-null testPath" })
              }
              const absPath = `${repoRoot}/${input.testPath}`
              const exists = yield* fs.exists(absPath).pipe(Effect.orDie)
              if (!exists) {
                return yield* new WorkItemGatewayError({
                  reason: `cited testPath does not exist on disk: ${input.testPath}`,
                })
              }
            }
            const bodyRef = yield* contentStore.put(encoder.encode(input.body)).pipe(Effect.orDie)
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

          definePainTag: Effect.fn('EventStoreWorkItemGateway.definePainTag')(function* (input: DefinePainTagInput) {
            const correlationId = yield* CurrentCorrelationId
            const tenantId = yield* CurrentTenantId
            yield* store
              .append({
                actor: 'alfred',
                correlationId,
                kind: EventKind.PainTagDefined,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  color: input.color,
                  meaning: input.meaning,
                  name: input.name,
                  tagId: input.tagId,
                },
                schemaV: 1,
                sessionId: bootstrapSessionId,
                storyRef: 'PAIN',
                tenantId,
              })
              .pipe(Effect.orDie)
          }),

          openPainItem: Effect.fn('EventStoreWorkItemGateway.openPainItem')(function* (input: OpenPainItemInput) {
            const bodyRef = yield* contentStore.put(encoder.encode(input.body)).pipe(Effect.orDie)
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
              bodyRef = yield* contentStore.put(encoder.encode(input.body)).pipe(Effect.orDie)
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

          tagPainItem: Effect.fn('EventStoreWorkItemGateway.tagPainItem')(function* (input: TagPainItemInput) {
            const correlationId = yield* CurrentCorrelationId
            const tenantId = yield* CurrentTenantId
            yield* store
              .append({
                actor: 'alfred',
                correlationId,
                kind: EventKind.PainItemTagged,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  painId: input.painId,
                  tagId: input.tagId,
                },
                schemaV: 1,
                sessionId: bootstrapSessionId,
                storyRef: 'PAIN',
                tenantId,
              })
              .pipe(Effect.orDie)
          }),

          untagPainItem: Effect.fn('EventStoreWorkItemGateway.untagPainItem')(function* (input: TagPainItemInput) {
            const correlationId = yield* CurrentCorrelationId
            const tenantId = yield* CurrentTenantId
            yield* store
              .append({
                actor: 'alfred',
                correlationId,
                kind: EventKind.PainItemUntagged,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  painId: input.painId,
                  tagId: input.tagId,
                },
                schemaV: 1,
                sessionId: bootstrapSessionId,
                storyRef: 'PAIN',
                tenantId,
              })
              .pipe(Effect.orDie)
          }),
        })
      }),
    ),
}
