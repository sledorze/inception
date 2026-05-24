/**
 * Acceptance tests for `packages/host/bin/loop-health.ts` CLI (TODO 17.5).
 *
 * Replaces `loopHealthScript.unit.test.ts` (which tested `scripts/loop-health.sh`).
 *
 * Contracts pinned:
 *   exit 0 — clean repo state (open PAIN backlog within threshold)
 *   exit 1 — PAIN backlog exceeds threshold (> 4 open items)
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from '@effect/vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..')

describe('loop-health CLI — exit-code contract', () => {
  it('exits 0 on clean repo state (no PAIN items)', () => {
    const result = spawnSync('node', ['--import', 'tsx', 'packages/host/bin/loop-health.ts'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(result.status).toBe(0)
  }, 60_000)

  it('exits 1 when open PAIN backlog exceeds threshold (> 4 items)', () => {
    // Seed a temp SQLite db with 5 PainItemOpened events. The CLI reads
    // EVENT_STORE_PATH so we can inject the db without touching the real store.
    const tmpDir = mkdtempSync(join(tmpdir(), 'loop-health-test-'))
    const dbPath = join(tmpDir, 'events.db')

    try {
      const require = createRequire(import.meta.url)
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Database = require('better-sqlite3') as typeof import('better-sqlite3').default
      const db = new Database(dbPath)

      db.exec(`
        CREATE TABLE effect_sql_migrations (
          migration_id INTEGER PRIMARY KEY NOT NULL,
          created_at   DATETIME NOT NULL DEFAULT current_timestamp,
          name         VARCHAR(255) NOT NULL
        );
        INSERT INTO effect_sql_migrations (migration_id, name) VALUES
          (1, '1_initial_schema'),
          (2, '2_tenant_isolation'),
          (3, '3_kind_index'),
          (4, '4_occurred_at_index');
        CREATE TABLE events (
          id             TEXT    PRIMARY KEY,
          kind           TEXT    NOT NULL,
          actor          TEXT    NOT NULL,
          story_ref      TEXT    NOT NULL,
          tenant_id      TEXT    NOT NULL DEFAULT 'default',
          session_id     TEXT    NOT NULL,
          correlation_id TEXT    NOT NULL,
          content_hash   TEXT    NOT NULL UNIQUE,
          prev_hash      TEXT    NOT NULL,
          schema_v       INTEGER NOT NULL,
          occurred_at    TEXT    NOT NULL,
          payload        TEXT    NOT NULL
        );
        CREATE INDEX idx_events_kind ON events(kind);
        CREATE INDEX idx_events_occurred_at ON events(occurred_at);
      `)

      const insert = db.prepare(`
        INSERT INTO events (id, kind, actor, story_ref, tenant_id, session_id,
          correlation_id, content_hash, prev_hash, schema_v, occurred_at, payload)
        VALUES (?, 'PainItemOpened', 'host', 'S17', 'default', 'sess',
          'corr', ?, '', 1, '2026-01-01T00:00:00.000Z', ?)
      `)

      for (let i = 1; i <= 5; i++) {
        const painId = `PAIN-exit1-${i}`
        insert.run(
          randomUUID(),
          randomUUID(),
          JSON.stringify({ bodyRef: 'deadbeef', painId, severity: 'P2', title: `Test pain ${i}` }),
        )
      }

      db.close()

      const result = spawnSync('node', ['--import', 'tsx', 'packages/host/bin/loop-health.ts'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: { ...process.env, EVENT_STORE_PATH: dbPath },
        timeout: 60_000,
      })
      expect(result.status).toBe(1)
    } finally {
      rmSync(tmpDir, { force: true, recursive: true })
    }
  }, 60_000)
})
