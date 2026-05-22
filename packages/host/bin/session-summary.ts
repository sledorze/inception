#!/usr/bin/env node
/**
 * Prints a one-line session summary derived from the EventStore — used by
 * `.claude/hooks/session-context.sh` after the MD files were retired (S19).
 *
 * Output (single line, designed to be embedded in additionalContext):
 *   PAIN: <N> open — top: <id> <title>
 *   TODO: <id> <title>
 *
 * Multi-line, one segment per available signal. Empty stdout if nothing open.
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Effect, Layer, Schema } from 'effect'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { SqliteEventStore } from '../src/adapters/driven/SqliteEventStore.ts'
import {
  EventKind,
  PainItemArchivedPayload,
  PainItemOpenedPayload,
  TodoItemCompletedPayload,
  TodoItemOpenedPayload,
  TodoItemStartedPayload,
} from '../src/domain/events.ts'
import { EventStore } from '../src/ports/driven/EventStore.ts'

const __dir = new URL('.', import.meta.url).pathname

const main = Effect.gen(function* () {
  const store = yield* EventStore

  const painEvents = yield* store
    .query({ kind: [EventKind.PainItemOpened, EventKind.PainItemArchived] })
    .pipe(Effect.orDie)
  const open = new Map<string, string>()
  for (const e of painEvents) {
    if (e.kind === EventKind.PainItemArchived) {
      const p = yield* Schema.decodeUnknownEffect(PainItemArchivedPayload)(e.payload).pipe(Effect.orDie)
      open.delete(p.painId)
    } else {
      const p = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(e.payload).pipe(Effect.orDie)
      open.set(p.painId, p.title)
    }
  }
  // Numeric-aware ordering: P3 < P10. Lower id ≈ older, so default to ascending id for "top".
  const sortedPain = [...open.entries()].sort(([a], [b]) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10))

  const todoEvents = yield* store
    .query({ kind: [EventKind.TodoItemOpened, EventKind.TodoItemStarted, EventKind.TodoItemCompleted] })
    .pipe(Effect.orDie)
  const todo = new Map<string, { status: string; title: string }>()
  for (const e of todoEvents) {
    if (e.kind === EventKind.TodoItemCompleted) {
      const p = yield* Schema.decodeUnknownEffect(TodoItemCompletedPayload)(e.payload).pipe(Effect.orDie)
      todo.set(p.todoId, { status: 'done', title: p.title })
    } else if (e.kind === EventKind.TodoItemStarted) {
      const p = yield* Schema.decodeUnknownEffect(TodoItemStartedPayload)(e.payload).pipe(Effect.orDie)
      todo.set(p.todoId, { status: 'in-progress', title: p.title })
    } else {
      const p = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(e.payload).pipe(Effect.orDie)
      todo.set(p.todoId, { status: p.status, title: p.title })
    }
  }
  // First [in-progress] then [todo], ordered by todoId.
  const active = [...todo.entries()]
    .filter(([, v]) => v.status === 'in-progress' || v.status === 'todo')
    .sort(([a, va], [b, vb]) => {
      if (va.status !== vb.status) {
        return va.status === 'in-progress' ? -1 : 1
      }
      return a.localeCompare(b, undefined, { numeric: true })
    })

  const lines: string[] = []
  if (sortedPain.length > 0) {
    const [topId, topTitle] = sortedPain[0]!
    lines.push(`PAIN: ${sortedPain.length} open — top: ${topId} ${topTitle}`)
  }
  if (active.length > 0) {
    const [tid, t] = active[0]!
    lines.push(`TODO: [${t.status}] ${tid} ${t.title}`)
  }
  for (const line of lines) {
    yield* Effect.sync(() => process.stdout.write(`${line}\n`))
  }
})

const DB_PATH = process.env['EVENT_STORE_PATH'] ?? join(__dir, '..', 'data', 'events.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

const mainLayer = Layer.mergeAll(SqliteEventStore.layer(DB_PATH))

NodeRuntime.runMain({ disablePrettyLogger: true })(Effect.provide(main, mainLayer))
