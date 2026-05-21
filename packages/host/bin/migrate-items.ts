#!/usr/bin/env node
/**
 * One-shot migration (S18): seed existing docs/PAIN.md open items and docs/TODO.md
 * items as PainItemOpened / TodoItemOpened events in the EventStore.
 *
 * Idempotent: EventStore.append uses INSERT OR IGNORE on contentHash, so re-running
 * produces no duplicates. Safe to run multiple times.
 *
 * Usage:
 *   tsx packages/host/bin/migrate-items.ts
 *   EVENT_STORE_PATH=data/events.db tsx packages/host/bin/migrate-items.ts
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DateTime, Effect, Layer, Logger } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { GitContentStore } from '../src/adapters/driven/GitContentStore.ts'
import { SqliteEventStore } from '../src/adapters/driven/SqliteEventStore.ts'
import { EventKind } from '../src/domain/events.ts'
import { bootstrapSessionId } from '../src/domain/ids.ts'
import { parsePainMd } from '../src/domain/painParser.ts'
import { parseTodoMd } from '../src/domain/todoParser.ts'
import { ContentStore } from '../src/ports/driven/ContentStore.ts'
import { EventStore } from '../src/ports/driven/EventStore.ts'

const __dir = new URL('.', import.meta.url).pathname
const REPO_ROOT = join(__dir, '..', '..', '..')

// ─── severity label → canonical tier ─────────────────────────────────────────

function toEventSeverity(raw: string): 'P0' | 'P1' | 'P2' | 'P3' {
  const lower = raw.toLowerCase()
  if (lower.includes('block')) {
    return 'P0'
  }
  if (lower.includes('slow')) {
    return 'P1'
  }
  return 'P2'
}

// ─── migration effect ─────────────────────────────────────────────────────────

const migrate = Effect.gen(function* () {
  const store = yield* EventStore
  const contentStore = yield* ContentStore

  // ── PAIN items ──────────────────────────────────────────────────────────────
  const painMd = readFileSync(join(REPO_ROOT, 'docs', 'PAIN.md'), 'utf8')
  const painItems = parsePainMd(painMd)

  // Extract full block text for each item (everything between ## P<n> headings).
  const blocks = extractPainBlocks(painMd)

  yield* Effect.log(`Migrating ${painItems.length} open PAIN item(s)…`)
  for (const item of painItems) {
    const body = blocks[item.id] ?? `## ${item.id} — ${item.title}\n\n${item.symptom ?? ''}`
    const bodyRef = yield* contentStore.put(new TextEncoder().encode(body)).pipe(Effect.orDie)
    yield* store
      .append({
        actor: 'claude',
        correlationId: `migrate-pain-items/${item.id}`,
        kind: EventKind.PainItemOpened,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          bodyRef,
          painId: item.id,
          severity: toEventSeverity(item.severity),
          title: item.title,
        },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'PAIN',
        tenantId: 'default',
      })
      .pipe(Effect.orDie)
    yield* Effect.log(`  ✓ PAIN ${item.id}: ${item.title}`)
  }

  // ── TODO items ──────────────────────────────────────────────────────────────
  const todoMd = readFileSync(join(REPO_ROOT, 'docs', 'TODO.md'), 'utf8')
  const todoItems = parseTodoMd(todoMd)

  yield* Effect.log(`\nMigrating ${todoItems.length} TODO item(s)…`)
  for (const item of todoItems) {
    yield* store
      .append({
        actor: 'claude',
        correlationId: `migrate-todo-items/${item.id}`,
        kind: EventKind.TodoItemOpened,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          phase: item.phase,
          status: item.status,
          title: item.title,
          todoId: item.id,
        },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'TODO',
        tenantId: 'default',
      })
      .pipe(Effect.orDie)
    yield* Effect.log(`  ✓ TODO ${item.id} [${item.status}]: ${item.title}`)
  }

  yield* Effect.log(
    `\nMigration complete: ${painItems.length} PAIN + ${todoItems.length} TODO events appended (idempotent re-run = no-op)`,
  )
})

// Extract full block text per pain ID from PAIN.md.
function extractPainBlocks(md: string): Record<string, string> {
  const result: Record<string, string> = {}
  const parts = md.split(/\n---\n/)
  for (const part of parts) {
    const m = /^(P\d+)\s*[—–-]/u.exec(part.trimStart().replace(/^## /, ''))
    if (m?.[1] !== undefined) {
      result[m[1]] = part.trim()
    }
  }
  return result
}

// ─── layer + entrypoint ───────────────────────────────────────────────────────

const DB_PATH = process.env['EVENT_STORE_PATH'] ?? join(__dir, '..', 'data', 'events.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

const mainLayer = Layer.mergeAll(
  SqliteEventStore.layer(DB_PATH),
  GitContentStore.layer(REPO_ROOT),
  NodeFileSystem.layer,
  NodePath.layer,
  Logger.layer([Logger.consolePretty({ stderr: false })]),
)

NodeRuntime.runMain()(Effect.provide(migrate, mainLayer))
