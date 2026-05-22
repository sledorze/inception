#!/usr/bin/env node
/**
 * Plain-Node session-summary — projects open PAIN + next TODO from the event
 * store and prints a one-line summary. Used by .claude/hooks/session-context.sh
 * on every Claude Code launch, so cold-start latency matters.
 *
 * This is the .mjs sibling of session-summary.ts: same output, no tsx/Effect
 * overhead (~80 ms vs ~450 ms).
 *
 * Output (multi-line):
 *   PAIN: <N> open — top: <id> <title>
 *   TODO: [<status>] <id> <title>
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const __dir = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const Database = require('better-sqlite3')

const dbPath = process.env.EVENT_STORE_PATH ?? join(__dir, '..', 'data', 'events.db')
const db = new Database(dbPath, { readonly: true })

// PAIN projection — walk events in insertion order; latest event per painId wins.
const painRows = db
  .prepare(
    "SELECT kind, json_extract(payload, '$.painId') AS pain_id, json_extract(payload, '$.title') AS title " +
      "FROM events WHERE kind IN ('PainItemOpened','PainItemArchived') ORDER BY rowid",
  )
  .all()
const open = new Map()
for (const row of painRows) {
  if (row.kind === 'PainItemArchived') {
    open.delete(row.pain_id)
  } else {
    open.set(row.pain_id, row.title)
  }
}
const sortedPain = [...open.entries()].sort(([a], [b]) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10))

// TODO projection — kind → status mapping; latest event per todoId wins.
const todoRows = db
  .prepare(
    "SELECT kind, json_extract(payload, '$.todoId') AS todo_id, json_extract(payload, '$.status') AS status, " +
      "json_extract(payload, '$.title') AS title " +
      "FROM events WHERE kind IN ('TodoItemOpened','TodoItemStarted','TodoItemCompleted') ORDER BY rowid",
  )
  .all()
const todo = new Map()
for (const row of todoRows) {
  if (row.kind === 'TodoItemCompleted') {
    todo.set(row.todo_id, { status: 'done', title: row.title })
  } else if (row.kind === 'TodoItemStarted') {
    todo.set(row.todo_id, { status: 'in-progress', title: row.title })
  } else {
    todo.set(row.todo_id, { status: row.status, title: row.title })
  }
}
const active = [...todo.entries()]
  .filter(([, v]) => v.status === 'in-progress' || v.status === 'todo')
  .sort(([a, va], [b, vb]) => {
    if (va.status !== vb.status) return va.status === 'in-progress' ? -1 : 1
    return a.localeCompare(b, undefined, { numeric: true })
  })

if (sortedPain.length > 0) {
  const [id, title] = sortedPain[0]
  process.stdout.write(`PAIN: ${sortedPain.length} open — top: ${id} ${title}\n`)
}
if (active.length > 0) {
  const [id, t] = active[0]
  process.stdout.write(`TODO: [${t.status}] ${id} ${t.title}\n`)
}
