import { Effect, Exit, Layer, Request, RequestResolver, Schema } from 'effect'
import type { LoopHealth, PainItem, PainTag, TodoItem } from '../../domain/loopHealth.ts'
import { parsePainMd } from '../../domain/painParser.ts'
import { makeSessionId } from '../../domain/ids.ts'
import {
  EventKind,
  PainItemArchivedPayload,
  PainItemOpenedPayload,
  PainItemTaggedPayload,
  PainItemUntaggedPayload,
  PainTagDefinedPayload,
  TodoItemCompletedPayload,
  TodoItemOpenedPayload,
  TodoItemStartedPayload,
  WorkflowRunCompletedPayload,
  WorkflowRunFailedPayload,
  WorkflowRunStartedPayload,
} from '../../domain/events.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { AdminQuery, AdminQueryError, TodoItemNotFound } from '../../ports/driving/AdminQuery.ts'
import type {
  PainArchiveEntry,
  PainArchiveFilter,
  TodoActivityEntry,
  TodoActivityFilter,
  TodoItemDetail,
  WorkflowRunSummary,
} from '../../ports/driving/AdminQuery.ts'
import type { ObservedEvent, TraceQuery } from '../../ports/driving/ObservabilityGateway.ts'

// ─── body request (RequestResolver pattern) ───────────────────────────────────
//
// Each PainItemArchived event stores its full body text in ContentStore (CAS).
// Rather than calling contentStore.get(ref) N times sequentially, we use
// Effect's Request/RequestResolver abstraction:
//  - Multiple concurrent Effect.request calls are batched into one resolver invocation.
//  - RequestResolver.withCache deduplicates identical bodyRef hashes within a query.

class GetBody extends Request.Class<{ readonly ref: string }, string | null, AdminQueryError, never> {}

// ─── adapter ─────────────────────────────────────────────────────────────────

export const EventStoreAdminQuery = {
  layer: Layer.effect(
    AdminQuery,
    Effect.gen(function* () {
      const store = yield* EventStore
      const contentStore = yield* ContentStore

      const bodyResolver = yield* RequestResolver.make<GetBody>(function (entries) {
        return Effect.all(
          entries.map(entry =>
            contentStore.get(entry.request.ref).pipe(
              Effect.map(bytes => (bytes !== undefined ? new TextDecoder().decode(bytes) : null)),
              Effect.matchEffect({
                onFailure: cause => Effect.sync(() => entry.completeUnsafe(Exit.fail(new AdminQueryError({ cause })))),
                onSuccess: body => Effect.sync(() => entry.completeUnsafe(Exit.succeed(body))),
              }),
            ),
          ),
          { concurrency: 'unbounded' },
        ).pipe(Effect.asVoid)
      }).pipe(RequestResolver.withCache({ capacity: 1024 }))

      const getBody = (ref: string) => Effect.request(new GetBody({ ref }), bodyResolver)

      const toAdminQueryError = (cause: unknown): AdminQueryError => new AdminQueryError({ cause })

      const query = AdminQuery.of({
        listWorkflowRuns: (): Effect.Effect<readonly WorkflowRunSummary[], AdminQueryError> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({
                kind: [
                  EventKind.WorkflowRunStarted,
                  EventKind.WorkflowRunCompleted,
                  EventKind.WorkflowRunFailed,
                  EventKind.WorkflowRunCancelled,
                ],
              })
              .pipe(Effect.mapError(toAdminQueryError))

            const runs = new Map<string, WorkflowRunSummary>()
            for (const e of events) {
              if (e.kind === EventKind.WorkflowRunStarted) {
                const p = yield* Schema.decodeUnknownEffect(WorkflowRunStartedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                runs.set(p.runId, {
                  runId: p.runId,
                  startedAt: e.occurredAt,
                  status: 'running',
                  version: p.version,
                  workflowId: p.workflowId,
                })
              } else if (e.kind === EventKind.WorkflowRunCompleted) {
                const p = yield* Schema.decodeUnknownEffect(WorkflowRunCompletedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                const existing = runs.get(p.runId)
                if (existing !== undefined) {
                  runs.set(p.runId, {
                    ...existing,
                    durationMs: p.durationMs,
                    status: 'completed',
                    stepCount: p.stepCount,
                  })
                }
              } else if (e.kind === EventKind.WorkflowRunFailed) {
                const p = yield* Schema.decodeUnknownEffect(WorkflowRunFailedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                const existing = runs.get(p.runId)
                if (existing !== undefined) {
                  runs.set(p.runId, {
                    ...existing,
                    durationMs: p.durationMs,
                    error: p.error,
                    ...(p.failedStepId !== undefined ? { failedStepId: p.failedStepId } : {}),
                    status: 'failed',
                  })
                }
              } else {
                // WorkflowRunCancelled — mark as cancelled if we have a started entry
                const payload = e.payload as { runId?: string }
                if (typeof payload?.runId === 'string') {
                  const existing = runs.get(payload.runId)
                  if (existing !== undefined) {
                    runs.set(payload.runId, { ...existing, status: 'cancelled' })
                  }
                }
              }
            }
            return [...runs.values()]
          }),

        listPainTags: (): Effect.Effect<readonly PainTag[], AdminQueryError> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({ kind: [EventKind.PainTagDefined] })
              .pipe(Effect.mapError(toAdminQueryError))

            const tags = new Map<string, PainTag>()
            for (const e of events) {
              const p = yield* Schema.decodeUnknownEffect(PainTagDefinedPayload)(e.payload).pipe(
                Effect.mapError(toAdminQueryError),
              )
              tags.set(p.tagId, { color: p.color, meaning: p.meaning, name: p.name, tagId: p.tagId })
            }
            return [...tags.values()]
          }),

        metrics: (): Effect.Effect<LoopHealth, AdminQueryError> =>
          Effect.gen(function* () {
            const [painItems, todoItems, allEvents, archivedEvents] = yield* Effect.all(
              [
                query.pain(),
                query.work(),
                store.query({}).pipe(Effect.mapError(toAdminQueryError)),
                store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.mapError(toAdminQueryError)),
              ],
              { concurrency: 'unbounded' },
            )
            return {
              archivedPainItems: archivedEvents.length,
              doneTodoItems: todoItems.filter(t => t.status === 'done').length,
              eventCount: allEvents.length,
              openPainItems: painItems.length,
              openTodoItems: todoItems.filter(t => t.status === 'todo' || t.status === 'in-progress').length,
            }
          }),

        // Project open PAIN items by walking PainItemOpened + PainItemArchived + PainItemTagged + PainItemUntagged
        // events in store insertion order (event-id ascending). For each painId, the last
        // event encountered determines its current state: an Opened later than an
        // Archived re-opens the item. Event order is used rather than occurredAt
        // timestamps to avoid same-millisecond ties.
        pain: (): Effect.Effect<readonly PainItem[], AdminQueryError> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({
                kind: [
                  EventKind.PainItemOpened,
                  EventKind.PainItemArchived,
                  EventKind.PainItemTagged,
                  EventKind.PainItemUntagged,
                ],
              })
              .pipe(Effect.mapError(toAdminQueryError))

            const currentOpen = new Map<string, { bodyRef: string; openedBy: string; title: string }>()
            const tagsByPain = new Map<string, Set<string>>()
            for (const e of events) {
              if (e.kind === EventKind.PainItemArchived) {
                const p = yield* Schema.decodeUnknownEffect(PainItemArchivedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                currentOpen.delete(p.painId)
              } else if (e.kind === EventKind.PainItemTagged) {
                const p = yield* Schema.decodeUnknownEffect(PainItemTaggedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                const existing = tagsByPain.get(p.painId) ?? new Set<string>()
                existing.add(p.tagId)
                tagsByPain.set(p.painId, existing)
              } else if (e.kind === EventKind.PainItemUntagged) {
                const p = yield* Schema.decodeUnknownEffect(PainItemUntaggedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                tagsByPain.get(p.painId)?.delete(p.tagId)
              } else {
                const p = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                currentOpen.set(p.painId, { bodyRef: p.bodyRef, openedBy: e.actor, title: p.title })
              }
            }

            return yield* Effect.all(
              [...currentOpen.entries()].map(([painId, info]) =>
                getBody(info.bodyRef).pipe(
                  Effect.map((body): PainItem => {
                    const parsed = body !== null ? parsePainMd(body) : []
                    const fromBody = parsed.find(it => it.id === painId)
                    const tags = [...(tagsByPain.get(painId) ?? [])]
                    return {
                      candidateFix: fromBody?.candidateFix,
                      id: painId,
                      openedBy: info.openedBy,
                      severity: fromBody?.severity ?? 'unknown',
                      status: 'open',
                      symptom: fromBody?.symptom,
                      tags: tags.length > 0 ? tags : undefined,
                      title: info.title,
                    }
                  }),
                ),
              ),
              { concurrency: 'unbounded' },
            )
          }),

        painArchive: (filter?: PainArchiveFilter): Effect.Effect<readonly PainArchiveEntry[], AdminQueryError> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({
                kind: [EventKind.PainItemArchived],
                ...(filter?.since !== undefined && { since: filter.since }),
                ...(filter?.until !== undefined && { until: filter.until }),
                ...(filter?.limit !== undefined && { limit: filter.limit }),
              })
              .pipe(Effect.mapError(toAdminQueryError))

            let entries = yield* Effect.all(
              events.map(e =>
                Schema.decodeUnknownEffect(PainItemArchivedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                  Effect.flatMap(payload =>
                    getBody(payload.bodyRef).pipe(
                      Effect.map(
                        (body): PainArchiveEntry => ({
                          body,
                          bodyRef: payload.bodyRef,
                          closedAt: e.occurredAt,
                          closureType: payload.closureType,
                          commitRef: payload.commitRef,
                          eventId: e.id,
                          painId: payload.painId,
                          severity: payload.severity,
                          testPath: payload.testPath,
                        }),
                      ),
                    ),
                  ),
                ),
              ),
              { concurrency: 'unbounded' },
            )

            if (filter?.painId !== undefined) {
              const id = filter.painId
              entries = entries.filter(e => e.painId === id)
            }
            if (filter?.severity !== undefined) {
              const sev = filter.severity
              entries = entries.filter(e => e.severity === sev)
            }
            if (filter?.closureType !== undefined) {
              const ct = filter.closureType
              entries = entries.filter(e => e.closureType === ct)
            }

            return entries
          }),

        todoActivity: (filter?: TodoActivityFilter): Effect.Effect<readonly TodoActivityEntry[], AdminQueryError> =>
          Effect.gen(function* () {
            const kinds =
              filter?.status === 'completed' ? [EventKind.TodoItemCompleted]
              : filter?.status === 'started' ? [EventKind.TodoItemStarted]
              : [EventKind.TodoItemCompleted, EventKind.TodoItemStarted]

            const events = yield* store
              .query({
                kind: kinds,
                ...(filter?.since !== undefined && { since: filter.since }),
                ...(filter?.until !== undefined && { until: filter.until }),
                ...(filter?.limit !== undefined && { limit: filter.limit }),
              })
              .pipe(Effect.mapError(toAdminQueryError))

            let entries = yield* Effect.all(
              events.map(e =>
                e.kind === EventKind.TodoItemCompleted ?
                  Schema.decodeUnknownEffect(TodoItemCompletedPayload)(e.payload).pipe(
                    Effect.mapError(toAdminQueryError),
                    Effect.map(
                      (payload): TodoActivityEntry => ({
                        commitRef: payload.commitRef,
                        eventId: e.id,
                        occurredAt: e.occurredAt,
                        phase: payload.phase,
                        status: 'completed',
                        title: payload.title,
                        todoId: payload.todoId,
                      }),
                    ),
                  )
                : Schema.decodeUnknownEffect(TodoItemStartedPayload)(e.payload).pipe(
                    Effect.mapError(toAdminQueryError),
                    Effect.map(
                      (payload): TodoActivityEntry => ({
                        commitRef: null,
                        eventId: e.id,
                        occurredAt: e.occurredAt,
                        phase: payload.phase,
                        status: 'started',
                        title: payload.title,
                        todoId: payload.todoId,
                      }),
                    ),
                  ),
              ),
              { concurrency: 'unbounded' },
            )

            if (filter?.todoId !== undefined) {
              const id = filter.todoId
              entries = entries.filter(e => e.todoId === id)
            }

            return entries
          }),

        trace: (q: TraceQuery): Effect.Effect<readonly ObservedEvent[], AdminQueryError> =>
          store
            .query({
              ...(q.limit !== undefined ? { limit: q.limit } : {}),
              ...(q.storyRef !== undefined ? { storyRef: q.storyRef } : {}),
              ...(q.sessionId !== undefined ? { sessionId: makeSessionId(q.sessionId) } : {}),
            })
            .pipe(
              Effect.map(events =>
                events.map(
                  (e): ObservedEvent => ({
                    actor: e.actor,
                    contentHash: e.contentHash,
                    correlationId: e.correlationId,
                    id: e.id,
                    kind: e.kind,
                    occurredAt: e.occurredAt,
                    payload: e.payload,
                    prevHash: e.prevHash,
                    schemaV: e.schemaV,
                    sessionId: e.sessionId,
                    storyRef: e.storyRef,
                  }),
                ),
              ),
              Effect.mapError(toAdminQueryError),
            ),

        // Project per-todoId latest status. Events come from the store in insertion order
        // (ascending event-id); processing them sequentially and overwriting the map gives
        // the latest status without needing tie-breaking on occurredAt timestamps.
        work: (): Effect.Effect<readonly TodoItem[], AdminQueryError> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({ kind: [EventKind.TodoItemOpened, EventKind.TodoItemStarted, EventKind.TodoItemCompleted] })
              .pipe(Effect.mapError(toAdminQueryError))

            const latest = new Map<string, TodoItem>()
            for (const e of events) {
              let item: TodoItem
              if (e.kind === EventKind.TodoItemCompleted) {
                const p = yield* Schema.decodeUnknownEffect(TodoItemCompletedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                item = { id: p.todoId, phase: p.phase, status: 'done', title: p.title }
              } else if (e.kind === EventKind.TodoItemStarted) {
                const p = yield* Schema.decodeUnknownEffect(TodoItemStartedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                item = { id: p.todoId, phase: p.phase, status: 'in-progress', title: p.title }
              } else {
                const p = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                item = { id: p.todoId, phase: p.phase, status: p.status, title: p.title }
              }
              latest.set(item.id, item)
            }

            return [...latest.values()]
          }),

        // Look up a single TODO with body resolved from ContentStore (17.9).
        // Walks the same projection as work() but for one id; uses the Opened event's
        // bodyRef to fetch the markdown body lazily.
        workItem: (id: string): Effect.Effect<TodoItemDetail, AdminQueryError | TodoItemNotFound> =>
          Effect.gen(function* () {
            const events = yield* store
              .query({ kind: [EventKind.TodoItemOpened, EventKind.TodoItemStarted, EventKind.TodoItemCompleted] })
              .pipe(Effect.mapError(toAdminQueryError))

            let detail: TodoItemDetail | null = null
            let bodyRef: string | null = null

            for (const e of events) {
              if (e.kind === EventKind.TodoItemCompleted) {
                const p = yield* Schema.decodeUnknownEffect(TodoItemCompletedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                if (p.todoId === id && detail !== null) {
                  detail = { body: detail.body, id, phase: p.phase, status: 'done', title: p.title }
                }
              } else if (e.kind === EventKind.TodoItemStarted) {
                const p = yield* Schema.decodeUnknownEffect(TodoItemStartedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                if (p.todoId === id && detail !== null) {
                  detail = { body: detail.body, id, phase: p.phase, status: 'in-progress', title: p.title }
                }
              } else {
                const p = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(e.payload).pipe(
                  Effect.mapError(toAdminQueryError),
                )
                if (p.todoId === id) {
                  bodyRef = p.bodyRef ?? null
                  detail = { body: null, id, phase: p.phase, status: p.status, title: p.title }
                }
              }
            }

            if (detail === null) {
              return yield* new TodoItemNotFound({ todoId: id })
            }

            const body = bodyRef !== null ? yield* getBody(bodyRef) : null
            return { ...detail, body }
          }),
      })
      return query
    }),
  ),
}
