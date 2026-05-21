#!/usr/bin/env node
/**
 * One-shot migration: parse docs/PAIN-archive.md and append one PainItemArchived
 * event per entry into the persistent EventStore + ContentStore (P87 Phase 3).
 *
 * Idempotent: EventStore.append uses INSERT OR IGNORE on contentHash, so re-running
 * produces no duplicates. Safe to run multiple times.
 *
 * Usage:
 *   tsx packages/host/bin/migrate-pain-archive.ts
 *   EVENT_STORE_PATH=data/events.db tsx packages/host/bin/migrate-pain-archive.ts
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
import { ContentStore } from '../src/ports/driven/ContentStore.ts'
import { EventStore } from '../src/ports/driven/EventStore.ts'

// ─── types ────────────────────────────────────────────────────────────────────

type Severity = 'P0' | 'P1' | 'P2' | 'P3'
type ClosureType = 'fixed' | 'vocabulary-alignment' | 'closed-not-a-bug' | 'superseded-by'

interface ParsedEntry {
  readonly body: string
  readonly closureType: ClosureType
  readonly commitRef: string
  readonly painId: string
  readonly severity: Severity
  readonly testPath: string | null
}

// ─── parsing ──────────────────────────────────────────────────────────────────

const HEADING_RE = /^## (P\d+) —/m
const SEVERITY_RE = /\*\*Severity:\*\*\s*(.+)/
const FIXED_RE = /^FIXED\s+\S+\s+in\s+(.+?)(?:\s+—|\s+test:)/m
const TEST_PATH_RE = /(?:—\s*|^)test:\s*`?([^\s`]+)/m
const FILE_PREFIXES = ['packages/', 'e2e/', 'docs/', 'formal/', 'scripts/', '.claude/', 'lefthook.yml']

function parseSeverity(text: string): Severity {
  const m = SEVERITY_RE.exec(text)
  const raw = (m?.[1] ?? '').toLowerCase()
  if (raw.includes('block')) {
    return 'P0'
  }
  if (raw.includes('slow')) {
    return 'P1'
  }
  return 'P2'
}

function parseClosureType(body: string): ClosureType {
  const lower = body.toLowerCase()
  if (lower.includes('vocabulary alignment')) {
    return 'vocabulary-alignment'
  }
  if (lower.includes('closed-not-a-bug') || lower.includes('not a bug')) {
    return 'closed-not-a-bug'
  }
  if (lower.includes('superseded')) {
    return 'superseded-by'
  }
  return 'fixed'
}

function parseTestPath(body: string): string | null {
  const m = TEST_PATH_RE.exec(body)
  if (m === null || m[1] === undefined) {
    return null
  }
  const p = m[1].replace(/[`,.;]$/, '')
  if (FILE_PREFIXES.some(prefix => p.startsWith(prefix)) || p.endsWith('.ts') || p.endsWith('.tsx')) {
    return p
  }
  return null
}

function parseCommitRef(body: string): string {
  const m = FIXED_RE.exec(body)
  if (m === null || m[1] === undefined) {
    return 'unknown'
  }
  return m[1].trim().slice(0, 80)
}

function parseArchive(md: string): readonly ParsedEntry[] {
  // Split on either `---` separators OR new `## P<N>` headings, then extract one
  // entry per section.  Some consecutive entries lack `---` between them.
  const SPLIT_RE = /\n---\n|\n(?=## P\d+ [—–-])/g
  return md.split(SPLIT_RE).flatMap(section => {
    const headingMatch = HEADING_RE.exec(section)
    const painId = headingMatch?.[1]
    if (painId === undefined) {
      return []
    }
    return [
      {
        body: section.trim(),
        closureType: parseClosureType(section),
        commitRef: parseCommitRef(section),
        painId,
        severity: parseSeverity(section),
        testPath: parseTestPath(section),
      } satisfies ParsedEntry,
    ]
  })
}

// ─── migration effect ─────────────────────────────────────────────────────────

const __dir = new URL('.', import.meta.url).pathname
const REPO_ROOT = join(__dir, '..', '..', '..')

const migrate = Effect.gen(function* () {
  const store = yield* EventStore
  const contentStore = yield* ContentStore

  const archivePath = join(REPO_ROOT, 'docs', 'PAIN-archive.md')
  const md = readFileSync(archivePath, 'utf8')
  const entries = parseArchive(md)

  yield* Effect.log(`Parsed ${entries.length} entries from PAIN-archive.md`)

  let count = 0
  for (const entry of entries) {
    const bodyRef = yield* contentStore.put(new TextEncoder().encode(entry.body)).pipe(Effect.orDie)
    yield* store
      .append({
        actor: 'claude',
        correlationId: `migrate-pain-archive/${entry.painId}`,
        kind: EventKind.PainItemArchived,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          bodyRef,
          closureType: entry.closureType,
          commitRef: entry.commitRef,
          painId: entry.painId,
          severity: entry.severity,
          testPath: entry.testPath,
        },
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'PAIN',
        tenantId: 'default',
      })
      .pipe(Effect.orDie)
    count++
    yield* Effect.log(`  ✓ ${entry.painId} (${entry.closureType})`)
  }

  yield* Effect.log(`Migration complete: ${count} events appended (idempotent re-run = no-op)`)
})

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
