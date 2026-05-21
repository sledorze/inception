import { DateTime, Effect, FileSystem, Layer } from 'effect'
import { EventKind } from '../../domain/events.ts'
import { bootstrapSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { removePainBlock, toEventSeverity, updateTodoStatus } from '../../domain/workItemHelpers.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import {
  WorkItemGateway,
  WorkItemGatewayError,
  type ClosePainItemInput,
  type CompleteTodoItemInput,
  type OpenPainItemInput,
  type OpenTodoItemInput,
  type StartTodoItemInput,
} from '../../ports/driving/WorkItemGateway.ts'

export const EventStoreWorkItemGateway = {
  layer: (repoRoot: string) =>
    Layer.effect(
      WorkItemGateway,
      Effect.gen(function* () {
        const store = yield* EventStore
        const contentStore = yield* ContentStore
        const fs = yield* FileSystem.FileSystem

        return WorkItemGateway.of({
          closePainItem: Effect.fn('EventStoreWorkItemGateway.closePainItem')(function* (input: ClosePainItemInput) {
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
            const painMdPath = `${repoRoot}/docs/PAIN.md`
            const content = yield* fs.readFileString(painMdPath).pipe(Effect.orDie)
            const updated = removePainBlock(content, input.painId)
            if (updated !== content) {
              yield* fs.writeFileString(painMdPath, updated).pipe(Effect.orDie)
            }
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
            const todoMdPath = `${repoRoot}/docs/TODO.md`
            const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
            const updated = updateTodoStatus(content, input.todoId, 'done')
            if (updated !== content) {
              yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)
            }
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
            const painMdPath = `${repoRoot}/docs/PAIN.md`
            const current = yield* fs.readFileString(painMdPath).pipe(Effect.orDie)
            const block =
              input.body.startsWith('## ') ? input.body : `## ${input.painId} — ${input.title}\n\n${input.body}`
            const separator = current.trimEnd().endsWith('---') ? '\n\n' : '\n\n---\n\n'
            yield* fs
              .writeFileString(painMdPath, `${current.trimEnd()}${separator}${block.trimEnd()}\n`)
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
            const todoMdPath = `${repoRoot}/docs/TODO.md`
            const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
            const newLine = `- [${input.status}] **${input.todoId}** ${input.title}`
            const phaseHeader = `## Phase ${input.phase}`
            let updated: string
            const phaseIdx = content.indexOf(phaseHeader)
            if (phaseIdx !== -1) {
              const afterPhase = content.indexOf('\n## ', phaseIdx + 1)
              const insertAt = afterPhase === -1 ? content.length : afterPhase
              updated = `${content.slice(0, insertAt).trimEnd()}\n${newLine}\n${content.slice(insertAt)}`
            } else {
              updated = `${content.trimEnd()}\n\n${phaseHeader}\n\n${newLine}\n`
            }
            yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)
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
            const todoMdPath = `${repoRoot}/docs/TODO.md`
            const content = yield* fs.readFileString(todoMdPath).pipe(Effect.orDie)
            const updated = updateTodoStatus(content, input.todoId, 'in-progress')
            if (updated !== content) {
              yield* fs.writeFileString(todoMdPath, updated).pipe(Effect.orDie)
            }
          }),
        })
      }),
    ),
}
