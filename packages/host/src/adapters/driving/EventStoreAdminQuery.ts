import { Effect, Exit, FileSystem, Layer, Request, RequestResolver, Schema } from 'effect'
import type { LoopHealth, PainItem, TodoItem } from '../../domain/loopHealth.ts'
import { parsePainMd } from '../../domain/painParser.ts'
import { parseTodoMd } from '../../domain/todoParser.ts'
import { makeSessionId } from '../../domain/ids.ts'
import {
  EventKind,
  PainItemArchivedPayload,
  TodoItemCompletedPayload,
  TodoItemStartedPayload,
} from '../../domain/events.ts'
import { ContentStore } from '../../ports/driven/ContentStore.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { AdminQuery, AdminQueryError } from '../../ports/driving/AdminQuery.ts'
import type {
  PainArchiveEntry,
  PainArchiveFilter,
  TodoActivityEntry,
  TodoActivityFilter,
} from '../../ports/driving/AdminQuery.ts'
import type { ObservedEvent, TraceQuery } from '../../ports/driving/ObservabilityGateway.ts'

export interface AdminQueryPaths {
  readonly painMd: string
  readonly todoMd: string
}

// ─── body request (RequestResolver pattern) ───────────────────────────────────
//
// Each PainItemArchived event stores its full body text in ContentStore (CAS).
// Rather than calling contentStore.get(ref) N times sequentially, we use
// Effect's Request/RequestResolver abstraction:
//  - Multiple concurrent Effect.request calls are batched into one resolver invocation.
//  - RequestResolver.withCache deduplicates identical bodyRef hashes within a query.
//  Result: 1 resolver call per unique bodyRef, not N calls for N events.

class GetBody extends Request.Class<{ readonly ref: string }, string | null, AdminQueryError, never> {}

// ─── adapter ─────────────────────────────────────────────────────────────────

export const EventStoreAdminQuery = {
  layer: (paths: AdminQueryPaths) =>
    Layer.effect(
      AdminQuery,
      Effect.gen(function* () {
        const store = yield* EventStore
        const contentStore = yield* ContentStore
        const fs = yield* FileSystem.FileSystem

        // Create the body resolver once per layer lifetime — the cache is shared
        // across all painArchive() calls made by this service instance.
        const bodyResolver = yield* RequestResolver.make<GetBody>(function (entries) {
          return Effect.all(
            entries.map(entry =>
              contentStore.get(entry.request.ref).pipe(
                Effect.map(bytes => (bytes !== undefined ? new TextDecoder().decode(bytes) : null)),
                Effect.matchEffect({
                  onFailure: cause =>
                    Effect.sync(() => entry.completeUnsafe(Exit.fail(new AdminQueryError({ cause })))),
                  onSuccess: body => Effect.sync(() => entry.completeUnsafe(Exit.succeed(body))),
                }),
              ),
            ),
            { concurrency: 'unbounded' },
          ).pipe(Effect.asVoid)
        }).pipe(RequestResolver.withCache({ capacity: 1024 }))

        const getBody = (ref: string) => Effect.request(new GetBody({ ref }), bodyResolver)

        const readMd = (path: string): Effect.Effect<string, AdminQueryError> =>
          fs.readFileString(path).pipe(Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause })))

        const toAdminQueryError = (cause: unknown): AdminQueryError => new AdminQueryError({ cause })

        const query = AdminQuery.of({
          metrics: (): Effect.Effect<LoopHealth, AdminQueryError> =>
            Effect.gen(function* () {
              // Run file reads and the store scan concurrently — all independent.
              const [painItems, todoItems, allEvents, archivedEvents] = yield* Effect.all(
                [
                  query.pain(),
                  query.work(),
                  store.query({}).pipe(Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause }))),
                  store
                    .query({ kind: [EventKind.PainItemArchived] })
                    .pipe(Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause }))),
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

          pain: (): Effect.Effect<readonly PainItem[], AdminQueryError> =>
            readMd(paths.painMd).pipe(Effect.map(parsePainMd)),

          painArchive: (filter?: PainArchiveFilter): Effect.Effect<readonly PainArchiveEntry[], AdminQueryError> =>
            Effect.gen(function* () {
              // Push date-range and limit filters to the store — the SQL index on
              // occurred_at makes these efficient without a full-table scan.
              const events = yield* store
                .query({
                  kind: [EventKind.PainItemArchived],
                  ...(filter?.since !== undefined && { since: filter.since }),
                  ...(filter?.until !== undefined && { until: filter.until }),
                  ...(filter?.limit !== undefined && { limit: filter.limit }),
                })
                .pipe(Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause })))

              // Decode all payloads AND fetch all bodies in parallel.
              // getBody uses RequestResolver.withCache — identical bodyRefs hit the
              // cache instead of making duplicate ContentStore calls.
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

              // Remaining filters are payload-level — must stay in memory.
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
              // 'status' maps directly to EventKind — push it to the store as a kind filter.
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
                .pipe(Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause })))

              // Decode all payloads in parallel.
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

              // todoId filter is payload-level — stays in memory.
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
                Effect.mapError((cause): AdminQueryError => new AdminQueryError({ cause })),
              ),

          work: (): Effect.Effect<readonly TodoItem[], AdminQueryError> =>
            readMd(paths.todoMd).pipe(Effect.map(parseTodoMd)),
        })
        return query
      }),
    ),
}
