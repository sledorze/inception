#!/usr/bin/env node
/**
 * Phase D — reconcile docs/PAIN.md ↔ docs/PAIN-archive.md ↔ docs/TODO.md against
 * the event store. Default mode is DRY-RUN: prints exactly what events would be
 * emitted to bring the projection in line with the MD files. Pass `--apply` to
 * actually emit them through WorkItemGateway.
 *
 * Designed to be re-runnable: the second invocation should be a no-op.
 *
 * Usage:
 *   tsx packages/host/bin/diff-items.ts            # dry-run
 *   tsx packages/host/bin/diff-items.ts --apply    # apply via gateway
 *   EVENT_STORE_PATH=… tsx packages/host/bin/diff-items.ts
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Effect, Layer, Logger, Schema } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { GitContentStore } from '../src/adapters/driven/GitContentStore.ts'
import { SqliteEventStore } from '../src/adapters/driven/SqliteEventStore.ts'
import { EventStoreWorkItemGateway } from '../src/adapters/driving/EventStoreWorkItemGateway.ts'
import {
  EventKind,
  PainItemArchivedPayload,
  PainItemOpenedPayload,
  TodoItemCompletedPayload,
  TodoItemOpenedPayload,
  TodoItemStartedPayload,
} from '../src/domain/events.ts'
import { parsePainMd } from '../src/domain/painParser.ts'
import { parseTodoMd } from '../src/domain/todoParser.ts'
import { EventStore } from '../src/ports/driven/EventStore.ts'
import { WorkItemGateway } from '../src/ports/driving/WorkItemGateway.ts'

const __dir = new URL('.', import.meta.url).pathname
const REPO_ROOT = join(__dir, '..', '..', '..')
const APPLY = process.argv.includes('--apply')

interface ArchiveEntry {
  readonly painId: string
  readonly title: string
  readonly commitRef: string
  readonly testPath: string | null
  readonly severity: 'P0' | 'P1' | 'P2' | 'P3'
  readonly body: string
}

function extractPainBlocks(md: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const part of md.split(/\n---\n/u)) {
    const m = /^(P\d+)\s*[—–-]/u.exec(part.trimStart().replace(/^## /u, ''))
    if (m?.[1] !== undefined) {
      result[m[1]] = part.trim()
    }
  }
  return result
}

function parseArchive(md: string): readonly ArchiveEntry[] {
  const entries: ArchiveEntry[] = []
  for (const part of md.split(/\n---\n/u)) {
    const text = part.trim()
    const head = /^## (P\d+) — (.+)/u.exec(text)
    if (head === null) {
      continue
    }
    const painId = head[1]!
    const title = head[2]!.trim()
    const commitMatch =
      /FIXED [\d-]+ in ([^\s—]+)/u.exec(text) ?? /FIXED [\d-]+ in (this commit|next commit[^\s—]*)/u.exec(text)
    const commitRef = commitMatch?.[1]?.replace(/[`,.]/gu, '') ?? 'unknown'
    const testMatch = /test:\s*`?([^`\s,]+)`?/u.exec(text)
    const testPath = testMatch?.[1] ?? null
    const sevMatch = /\*\*Severity:\*\*\s*(\w+)/u.exec(text)
    const sevRaw = sevMatch?.[1]?.toLowerCase() ?? ''
    const severity: 'P0' | 'P1' | 'P2' | 'P3' =
      sevRaw.startsWith('block') ? 'P0'
      : sevRaw.startsWith('slow') ? 'P1'
      : 'P2'
    entries.push({ body: text, commitRef, painId, severity, testPath, title })
  }
  return entries
}

const main = Effect.gen(function* () {
  const store = yield* EventStore

  // ── Project current event state ─────────────────────────────────────────────
  const painEvents = yield* store
    .query({ kind: [EventKind.PainItemOpened, EventKind.PainItemArchived] })
    .pipe(Effect.orDie)
  // `openInEvents` tracks current open state (walk all events; archive clears).
  // `everArchived` tracks any painId that has at least one archive event — used
  // to match archive MD entries regardless of ID reuse (P84/P86 archived for an
  // old issue then re-opened for an unrelated one — the old archive entry stays
  // matched by painId presence).
  const openInEvents = new Map<string, string>()
  const everArchived = new Set<string>()
  for (const e of painEvents) {
    if (e.kind === EventKind.PainItemArchived) {
      const p = yield* Schema.decodeUnknownEffect(PainItemArchivedPayload)(e.payload).pipe(Effect.orDie)
      openInEvents.delete(p.painId)
      everArchived.add(p.painId)
    } else {
      const p = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(e.payload).pipe(Effect.orDie)
      openInEvents.set(p.painId, p.title)
    }
  }

  const todoEvents = yield* store
    .query({ kind: [EventKind.TodoItemOpened, EventKind.TodoItemStarted, EventKind.TodoItemCompleted] })
    .pipe(Effect.orDie)
  const todoState = new Map<
    string,
    { status: 'todo' | 'in-progress' | 'done' | 'blocked' | 'parked'; phase: string; title: string }
  >()
  for (const e of todoEvents) {
    if (e.kind === EventKind.TodoItemCompleted) {
      const p = yield* Schema.decodeUnknownEffect(TodoItemCompletedPayload)(e.payload).pipe(Effect.orDie)
      todoState.set(p.todoId, { phase: p.phase, status: 'done', title: p.title })
    } else if (e.kind === EventKind.TodoItemStarted) {
      const p = yield* Schema.decodeUnknownEffect(TodoItemStartedPayload)(e.payload).pipe(Effect.orDie)
      todoState.set(p.todoId, { phase: p.phase, status: 'in-progress', title: p.title })
    } else {
      const p = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(e.payload).pipe(Effect.orDie)
      todoState.set(p.todoId, { phase: p.phase, status: p.status, title: p.title })
    }
  }

  // ── Parse MD source of truth ────────────────────────────────────────────────
  const painMd = readFileSync(join(REPO_ROOT, 'docs', 'PAIN.md'), 'utf8')
  const archiveMd = readFileSync(join(REPO_ROOT, 'docs', 'PAIN-archive.md'), 'utf8')
  const todoMd = readFileSync(join(REPO_ROOT, 'docs', 'TODO.md'), 'utf8')

  const painOpenItems = parsePainMd(painMd)
  const painOpenBlocks = extractPainBlocks(painMd)
  const archiveItems = parseArchive(archiveMd)
  const todoItems = parseTodoMd(todoMd)

  // ── Diff ────────────────────────────────────────────────────────────────────
  const toOpen: { painId: string; title: string; severity: string; body: string }[] = []
  for (const item of painOpenItems) {
    if (!openInEvents.has(item.id)) {
      toOpen.push({
        body: painOpenBlocks[item.id] ?? `## ${item.id} — ${item.title}\n\n${item.symptom ?? ''}`,
        painId: item.id,
        severity: item.severity,
        title: item.title,
      })
    }
  }

  const toArchive: ArchiveEntry[] = archiveItems.filter(e => !everArchived.has(e.painId))

  const todoChanges: { todoId: string; from: string; to: string; phase: string; title: string }[] = []
  for (const item of todoItems) {
    const proj = todoState.get(item.id)
    if (proj === undefined) {
      todoChanges.push({ from: '∅', phase: item.phase, title: item.title, to: item.status, todoId: item.id })
    } else if (proj.status !== item.status) {
      todoChanges.push({ from: proj.status, phase: item.phase, title: item.title, to: item.status, todoId: item.id })
    }
  }

  // ── Report ──────────────────────────────────────────────────────────────────
  yield* Effect.log(`\n=== PAIN ===`)
  yield* Effect.log(`  Open in MD:          ${painOpenItems.length}`)
  yield* Effect.log(`  Open in events:      ${openInEvents.size}`)
  yield* Effect.log(`  Archived in MD:      ${archiveItems.length}`)
  yield* Effect.log(`  Archive events:      ${everArchived.size} distinct painIds`)

  yield* Effect.log(`\n  Need PainItemOpened (${toOpen.length}):`)
  for (const e of toOpen) {
    yield* Effect.log(`    + ${e.painId}: ${e.title}`)
  }
  yield* Effect.log(`\n  Need PainItemArchived (${toArchive.length}):`)
  for (const e of toArchive) {
    yield* Effect.log(`    + ${e.painId}: ${e.title}  [commit=${e.commitRef}, test=${e.testPath ?? '∅'}]`)
  }

  yield* Effect.log(`\n=== TODO ===`)
  yield* Effect.log(`  Items in MD:    ${todoItems.length}`)
  yield* Effect.log(`  Items projected: ${todoState.size}`)
  yield* Effect.log(`\n  Status changes (${todoChanges.length}):`)
  for (const c of todoChanges) {
    yield* Effect.log(`    ${c.todoId} [${c.from} → ${c.to}]: ${c.title}`)
  }

  // ── Apply (only with --apply) ───────────────────────────────────────────────
  if (!APPLY) {
    yield* Effect.log(
      `\n(dry-run — pass --apply to emit ${toOpen.length + toArchive.length + todoChanges.length} events)`,
    )
    return
  }

  const gateway = yield* WorkItemGateway
  for (const e of toOpen) {
    yield* gateway.openPainItem(e).pipe(Effect.orDie)
    yield* Effect.log(`  ✓ opened ${e.painId}`)
  }
  for (const e of toArchive) {
    yield* gateway
      .closePainItem({
        body: e.body,
        closureType: 'fixed',
        commitRef: e.commitRef,
        painId: e.painId,
        severity: e.severity,
        testPath: e.testPath,
      })
      .pipe(Effect.orDie)
    yield* Effect.log(`  ✓ archived ${e.painId}`)
  }
  for (const c of todoChanges) {
    if (c.to === 'in-progress') {
      yield* gateway.startTodoItem({ phase: c.phase, title: c.title, todoId: c.todoId }).pipe(Effect.orDie)
    } else if (c.to === 'done') {
      yield* gateway
        .completeTodoItem({ commitRef: 'sync', phase: c.phase, title: c.title, todoId: c.todoId })
        .pipe(Effect.orDie)
    } else {
      yield* gateway
        .openTodoItem({
          phase: c.phase,
          status: c.to as 'todo' | 'blocked' | 'parked',
          title: c.title,
          todoId: c.todoId,
        })
        .pipe(Effect.orDie)
    }
    yield* Effect.log(`  ✓ ${c.todoId} → ${c.to}`)
  }
  yield* Effect.log(
    `\nApplied: ${toOpen.length} opened, ${toArchive.length} archived, ${todoChanges.length} todo changes`,
  )
})

const DB_PATH = process.env['EVENT_STORE_PATH'] ?? join(__dir, '..', 'data', 'events.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

const eventStoreLayer = SqliteEventStore.layer(DB_PATH)
const contentStoreLayer = GitContentStore.layer(REPO_ROOT)
const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(NodeFileSystem.layer),
)

const mainLayer = Layer.mergeAll(
  eventStoreLayer,
  contentStoreLayer,
  gatewayLayer,
  NodeFileSystem.layer,
  NodePath.layer,
  Logger.layer([Logger.consolePretty({ stderr: false })]),
)

NodeRuntime.runMain()(Effect.provide(main, mainLayer))
