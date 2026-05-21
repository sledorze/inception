import { DateTime, Effect, FileSystem, Layer, Schema } from 'effect'
import { McpServer, Tool, Toolkit } from 'effect/unstable/ai'
import * as NodeStdio from '@effect/platform-node/NodeStdio'
import { EventKind } from '../../domain/events.ts'
import { bootstrapSessionId } from '../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { AdminQuery } from '../../ports/driving/AdminQuery.ts'
import { ObservabilityGateway } from '../../ports/driving/ObservabilityGateway.ts'

const ListEventsTool = Tool.make('list-events', {
  description: 'Query events from the event store. Returns matching ObservedEvents.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Number),
    sessionId: Schema.optional(Schema.String),
    storyRef: Schema.optional(Schema.String),
  }),
  success: Schema.Array(Schema.Unknown),
})

const ReplayTool = Tool.make('replay', {
  description: 'Replay events in append order starting from the given event ID (inclusive).',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({ fromId: Schema.String }),
  success: Schema.Array(Schema.Unknown),
})

const FindPainArchiveTool = Tool.make('find-pain-archive', {
  description:
    'Query archived PAIN items from the event store. Returns PainArchiveEntry objects. ' +
    'All filters are optional and can be combined.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    closureType: Schema.optional(
      Schema.Literals(['fixed', 'vocabulary-alignment', 'closed-not-a-bug', 'superseded-by']),
    ),
    limit: Schema.optional(Schema.Number),
    painId: Schema.optional(Schema.String),
    severity: Schema.optional(Schema.Literals(['P0', 'P1', 'P2', 'P3'])),
    since: Schema.optional(Schema.String),
    until: Schema.optional(Schema.String),
  }),
  success: Schema.Array(Schema.Unknown),
})

const CompleteTodoItemTool = Tool.make('complete-todo-item', {
  description:
    'Mark a TODO item as completed and emit a TodoItemCompleted event. ' +
    'Actor policy enforced: only claude may complete TODO items.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    commitRef: Schema.optional(Schema.String),
    phase: Schema.String,
    title: Schema.String,
    todoId: Schema.String,
  }),
  success: Schema.Struct({ message: Schema.String }),
})

const StartTodoItemTool = Tool.make('start-todo-item', {
  description:
    'Mark a TODO item as started and emit a TodoItemStarted event. ' +
    'Actor policy enforced: only claude may start TODO items.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    phase: Schema.String,
    title: Schema.String,
    todoId: Schema.String,
  }),
  success: Schema.Struct({ message: Schema.String }),
})

const FindTodoActivityTool = Tool.make('find-todo-activity', {
  description:
    'Query TODO item state transitions from the event store. ' +
    'Returns TodoActivityEntry objects. All filters are optional and can be combined.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Number),
    since: Schema.optional(Schema.String),
    status: Schema.optional(Schema.Literals(['started', 'completed'])),
    todoId: Schema.optional(Schema.String),
    until: Schema.optional(Schema.String),
  }),
  success: Schema.Array(Schema.Unknown),
})

const ClosePainItemTool = Tool.make('close-pain-item', {
  description:
    'Archive a PAIN item as a typed PainItemArchived event. ' +
    'Body is stored in ContentStore (CAS); the event is content-hash idempotent (safe to re-run). ' +
    'For "fixed" closures, testPath must be a repo-relative path to the acceptance test and must exist on disk.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    body: Schema.String,
    closureType: Schema.Literals(['fixed', 'vocabulary-alignment', 'closed-not-a-bug', 'superseded-by']),
    commitRef: Schema.String,
    painId: Schema.String,
    severity: Schema.Literals(['P0', 'P1', 'P2', 'P3']),
    testPath: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({ message: Schema.String }),
})

const ObservabilityToolkit = Toolkit.make(
  ListEventsTool,
  ReplayTool,
  FindPainArchiveTool,
  CompleteTodoItemTool,
  StartTodoItemTool,
  FindTodoActivityTool,
  ClosePainItemTool,
)

const ObservabilityToolkitLive = ObservabilityToolkit.toLayer(
  Effect.gen(function* () {
    const gw = yield* ObservabilityGateway
    const adminQuery = yield* AdminQuery
    const eventStoreService = yield* EventStore
    const fs = yield* FileSystem.FileSystem
    const contentStore = yield* ContentStore
    const repoRoot = process.cwd()
    return ObservabilityToolkit.of({
      'close-pain-item': Effect.fn('ObservabilityToolkit.closePainItem')(function* (args) {
        if (args.closureType === 'fixed') {
          if (args.testPath === undefined || args.testPath === '') {
            return yield* Effect.fail({ message: "closureType 'fixed' requires testPath" })
          }
          const absPath = args.testPath.startsWith('/') ? args.testPath : `${repoRoot}/${args.testPath}`
          const pathExists = yield* fs.exists(absPath).pipe(Effect.orDie)
          if (!pathExists) {
            return yield* Effect.fail({ message: `testPath does not exist on disk: ${args.testPath}` })
          }
        }
        const bodyRef = yield* contentStore.put(new TextEncoder().encode(args.body)).pipe(Effect.orDie)
        const correlationId = yield* CurrentCorrelationId
        const tenantId = yield* CurrentTenantId
        yield* eventStoreService
          .append({
            actor: 'claude',
            correlationId,
            kind: EventKind.PainItemArchived,
            occurredAt: DateTime.formatIso(yield* DateTime.now),
            payload: {
              bodyRef,
              closureType: args.closureType,
              commitRef: args.commitRef,
              painId: args.painId,
              severity: args.severity,
              testPath: args.testPath ?? null,
            },
            schemaV: 1,
            sessionId: bootstrapSessionId,
            storyRef: 'PAIN',
            tenantId,
          })
          .pipe(Effect.orDie)
        return { message: `PainItemArchived: ${args.painId} (${args.closureType}) — bodyRef: ${bodyRef}` }
      }),
      'complete-todo-item': Effect.fn('ObservabilityToolkit.completeTodoItem')(function* (args) {
        const correlationId = yield* CurrentCorrelationId
        const tenantId = yield* CurrentTenantId
        yield* eventStoreService
          .append({
            actor: 'claude',
            correlationId,
            kind: EventKind.TodoItemCompleted,
            occurredAt: DateTime.formatIso(yield* DateTime.now),
            payload: { commitRef: args.commitRef ?? null, phase: args.phase, title: args.title, todoId: args.todoId },
            schemaV: 1,
            sessionId: bootstrapSessionId,
            storyRef: 'TODO',
            tenantId,
          })
          .pipe(Effect.orDie)
        return { message: `TodoItemCompleted: ${args.todoId}` }
      }),
      'find-pain-archive': Effect.fn('ObservabilityToolkit.findPainArchive')(function* (args) {
        return yield* adminQuery
          .painArchive({
            ...(args.closureType !== undefined && { closureType: args.closureType }),
            ...(args.limit !== undefined && { limit: args.limit }),
            ...(args.painId !== undefined && { painId: args.painId }),
            ...(args.severity !== undefined && { severity: args.severity }),
            ...(args.since !== undefined && { since: args.since }),
            ...(args.until !== undefined && { until: args.until }),
          })
          .pipe(Effect.mapError(error => ({ message: String(error.cause) })))
      }),
      'find-todo-activity': Effect.fn('ObservabilityToolkit.findTodoActivity')(function* (args) {
        return yield* adminQuery
          .todoActivity({
            ...(args.limit !== undefined && { limit: args.limit }),
            ...(args.since !== undefined && { since: args.since }),
            ...(args.status !== undefined && { status: args.status }),
            ...(args.todoId !== undefined && { todoId: args.todoId }),
            ...(args.until !== undefined && { until: args.until }),
          })
          .pipe(Effect.mapError(error => ({ message: String(error.cause) })))
      }),
      'list-events': Effect.fn('ObservabilityToolkit.listEvents')(function* (args) {
        return yield* gw
          .query({
            ...(args.limit !== undefined && { limit: args.limit }),
            ...(args.sessionId !== undefined && { sessionId: args.sessionId }),
            ...(args.storyRef !== undefined && { storyRef: args.storyRef }),
          })
          .pipe(Effect.mapError(error => ({ message: String(error.cause) })))
      }),
      replay: Effect.fn('ObservabilityToolkit.replay')(function* ({ fromId }) {
        const collected: unknown[] = []
        yield* gw
          .replay(fromId, e =>
            Effect.sync(() => {
              collected.push(e)
            }),
          )
          .pipe(Effect.mapError(error => ({ message: String(error.cause) })))
        return collected
      }),
      'start-todo-item': Effect.fn('ObservabilityToolkit.startTodoItem')(function* (args) {
        const correlationId = yield* CurrentCorrelationId
        const tenantId = yield* CurrentTenantId
        yield* eventStoreService
          .append({
            actor: 'claude',
            correlationId,
            kind: EventKind.TodoItemStarted,
            occurredAt: DateTime.formatIso(yield* DateTime.now),
            payload: { phase: args.phase, title: args.title, todoId: args.todoId },
            schemaV: 1,
            sessionId: bootstrapSessionId,
            storyRef: 'TODO',
            tenantId,
          })
          .pipe(Effect.orDie)
        return { message: `TodoItemStarted: ${args.todoId}` }
      }),
    })
  }),
)

// Entry points using Layer.launch + NodeRuntime.runMain must also provide
// Logger.layer([Logger.consolePretty({ stderr: true })]) — stdout is the JSON-RPC channel.
export const StdioMcpObservabilityAdapter = {
  layer: McpServer.toolkit(ObservabilityToolkit).pipe(
    Layer.provideMerge(ObservabilityToolkitLive),
    Layer.provide(McpServer.layerStdio({ name: 'inception-observability', version: '0.1.0' })),
    Layer.provide(NodeStdio.layer),
  ),
}
