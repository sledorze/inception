import { Effect, Schema } from 'effect'
import { McpServer, Tool, Toolkit } from 'effect/unstable/ai'
import * as NodeStdio from '@effect/platform-node/NodeStdio'
import { Layer } from 'effect'
import { AdminQuery } from '../../ports/driving/AdminQuery.ts'
import { ObservabilityGateway } from '../../ports/driving/ObservabilityGateway.ts'
import { WorkItemGateway } from '../../ports/driving/WorkItemGateway.ts'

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

const OpenPainItemTool = Tool.make('open-pain-item', {
  description:
    'Open a new PAIN item: emits a PainItemOpened event to the EventStore and stores the body ' +
    'in the ContentStore. EventStore is the source of truth. Note: not idempotent — each call ' +
    'creates a new event (use list-pain-items to check if a painId is already open first).',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    body: Schema.String, // full ## P<id> — Title\n\n... block
    painId: Schema.String, // 'P89'
    severity: Schema.String, // 'slows' | 'blocks' | 'annoys'
    title: Schema.String,
  }),
  success: Schema.Struct({ bodyRef: Schema.String, painId: Schema.String }),
})

const ListPainItemsTool = Tool.make('list-pain-items', {
  description:
    'List currently open PAIN items (projected from PainItemOpened/PainItemArchived events). ' +
    'Supports limit/offset pagination and orderBy.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Number),
    offset: Schema.optional(Schema.Number),
    orderBy: Schema.optional(Schema.Literals(['id', 'severity'])),
    orderDir: Schema.optional(Schema.Literals(['asc', 'desc'])),
  }),
  success: Schema.Struct({
    items: Schema.Array(Schema.Unknown),
    total: Schema.Number,
  }),
})

const OpenTodoItemTool = Tool.make('open-todo-item', {
  description: 'Open a new TODO item: emits TodoItemOpened event to EventStore. EventStore is the source of truth.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    body: Schema.optional(Schema.String),
    phase: Schema.String, // e.g. '18 — MCP-first PAIN/TODO management'
    status: Schema.optional(Schema.Literals(['todo', 'in-progress', 'blocked', 'parked'])),
    title: Schema.String,
    todoId: Schema.String, // e.g. '18.1'
  }),
  success: Schema.Struct({ todoId: Schema.String }),
})

const ListTodoItemsTool = Tool.make('list-todo-items', {
  description:
    'List current TODO items (projected from TodoItemOpened/Started/Completed events). ' +
    'Optionally filter by status. Supports limit/offset pagination and orderBy.',
  failure: Schema.Struct({ message: Schema.String }),
  failureMode: 'return',
  parameters: Schema.Struct({
    limit: Schema.optional(Schema.Number),
    offset: Schema.optional(Schema.Number),
    orderBy: Schema.optional(Schema.Literals(['id', 'phase', 'status'])),
    orderDir: Schema.optional(Schema.Literals(['asc', 'desc'])),
    status: Schema.optional(Schema.Literals(['todo', 'in-progress', 'done', 'blocked', 'parked'])),
  }),
  success: Schema.Struct({
    items: Schema.Array(Schema.Unknown),
    total: Schema.Number,
  }),
})

const ClosePainItemTool = Tool.make('close-pain-item', {
  description:
    'Archive a PAIN item as a typed PainItemArchived event. ' +
    'Body is stored in ContentStore (CAS). ' +
    'For "fixed" closures, testPath must be a repo-relative path to the acceptance test and ' +
    'must exist on disk (validated by the gateway; rejects the call otherwise).',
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
  OpenPainItemTool,
  ListPainItemsTool,
  OpenTodoItemTool,
  ListTodoItemsTool,
)

const ObservabilityToolkitLive = ObservabilityToolkit.toLayer(
  Effect.gen(function* () {
    const gw = yield* ObservabilityGateway
    const adminQuery = yield* AdminQuery
    const workItemGateway = yield* WorkItemGateway
    return ObservabilityToolkit.of({
      'close-pain-item': Effect.fn('ObservabilityToolkit.closePainItem')(function* (args) {
        return yield* workItemGateway
          .closePainItem({
            body: args.body,
            closureType: args.closureType,
            commitRef: args.commitRef,
            painId: args.painId,
            severity: args.severity,
            testPath: args.testPath ?? null,
          })
          .pipe(
            Effect.map(() => ({ message: `PainItemArchived: ${args.painId} (${args.closureType})` })),
            Effect.mapError(e => ({ message: e.reason })),
          )
      }),
      'complete-todo-item': Effect.fn('ObservabilityToolkit.completeTodoItem')(function* (args) {
        yield* workItemGateway
          .completeTodoItem({
            commitRef: args.commitRef ?? null,
            phase: args.phase,
            title: args.title,
            todoId: args.todoId,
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
      'list-pain-items': Effect.fn('ObservabilityToolkit.listPainItems')(function* (args) {
        const all = yield* adminQuery.pain().pipe(Effect.mapError(error => ({ message: String(error.cause) })))
        const SEVERITY_RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 }
        const dir = args.orderDir === 'desc' ? -1 : 1
        const sorted = [...all].sort((a, b) => {
          if (args.orderBy === 'severity') {
            return dir * ((SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9))
          }
          // default: sort by numeric ID (P87 < P88)
          return dir * (parseInt(a.id.slice(1), 10) - parseInt(b.id.slice(1), 10))
        })
        const offset = args.offset ?? 0
        const page = args.limit !== undefined ? sorted.slice(offset, offset + args.limit) : sorted.slice(offset)
        return { items: page, total: all.length }
      }),
      'list-todo-items': Effect.fn('ObservabilityToolkit.listTodoItems')(function* (args) {
        const all = yield* adminQuery.work().pipe(Effect.mapError(error => ({ message: String(error.cause) })))
        const filtered = args.status !== undefined ? all.filter(t => t.status === args.status) : all
        const STATUS_RANK: Record<string, number> = { blocked: 2, done: 4, 'in-progress': 0, parked: 3, todo: 1 }
        const dir = args.orderDir === 'desc' ? -1 : 1
        const sorted = [...filtered].sort((a, b) => {
          if (args.orderBy === 'phase') {
            return dir * a.phase.localeCompare(b.phase)
          }
          if (args.orderBy === 'status') {
            return dir * ((STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9))
          }
          // default: sort by todoId string (natural order preserves phase grouping)
          return dir * a.id.localeCompare(b.id, undefined, { numeric: true })
        })
        const offset = args.offset ?? 0
        const page = args.limit !== undefined ? sorted.slice(offset, offset + args.limit) : sorted.slice(offset)
        return { items: page, total: filtered.length }
      }),
      'open-pain-item': Effect.fn('ObservabilityToolkit.openPainItem')(function* (args) {
        return yield* workItemGateway
          .openPainItem({
            body: args.body,
            painId: args.painId,
            severity: args.severity,
            title: args.title,
          })
          .pipe(Effect.mapError(e => ({ message: e.reason })))
      }),
      'open-todo-item': Effect.fn('ObservabilityToolkit.openTodoItem')(function* (args) {
        return yield* workItemGateway
          .openTodoItem({
            ...(args.body !== undefined && { body: args.body }),
            phase: args.phase,
            status: args.status ?? 'todo',
            title: args.title,
            todoId: args.todoId,
          })
          .pipe(Effect.mapError(e => ({ message: e.reason })))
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
        yield* workItemGateway
          .startTodoItem({
            phase: args.phase,
            title: args.title,
            todoId: args.todoId,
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
