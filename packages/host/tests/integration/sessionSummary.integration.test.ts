/**
 * Integration test for `bin/session-summary.ts` — the script feeds the
 * SessionStart hook (.claude/hooks/session-context.sh). If it breaks,
 * every Claude Code launch loses its PAIN/TODO orientation silently.
 *
 * Seeds events directly in a tmp Sqlite DB (no MD files involved),
 * spawns the script with EVENT_STORE_PATH pointing at that DB, and
 * asserts stdout shape.
 */
import { spawnSync } from 'node:child_process'
import { Effect, FileSystem, Layer, Logger } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { GitContentStore } from '../../src/adapters/driven/GitContentStore.ts'
import { SqliteEventStore } from '../../src/adapters/driven/SqliteEventStore.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')
const SCRIPT = `${REPO_ROOT}/packages/host/bin/session-summary.ts`

describe('session-summary.ts', () => {
  it.effect('prints PAIN + TODO lines projected from the event store', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const tmp = yield* fs.makeTempDirectoryScoped({ prefix: 'inception-summary-' })
      const dbPath = `${tmp}/events.db`

      const seedLayer = Layer.mergeAll(
        SqliteEventStore.layer(dbPath),
        GitContentStore.layer(REPO_ROOT),
        NodeFileSystem.layer,
        Logger.layer([]),
      )
      const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(Layer.provide(seedLayer))
      const fullLayer = Layer.mergeAll(seedLayer, gatewayLayer)

      yield* Effect.gen(function* () {
        const gw = yield* WorkItemGateway
        yield* gw.openPainItem({
          body: '## P300 — Top of list\n\n**Severity:** slows',
          painId: 'P300',
          severity: 'slows',
          title: 'Top of list',
        })
        yield* gw.openTodoItem({ phase: '99', status: 'todo', title: 'My next thing', todoId: '99.1' })
      }).pipe(Effect.provide(fullLayer))

      const result = spawnSync('npx', ['--no-install', 'tsx', SCRIPT], {
        encoding: 'utf8',
        env: { ...process.env, EVENT_STORE_PATH: dbPath },
      })

      expect(result.status).toBe(0)
      expect(result.stdout).toMatch(/^PAIN: 1 open — top: P300 Top of list/mu)
      expect(result.stdout).toMatch(/^TODO: \[todo\] 99\.1 My next thing/mu)
    }).pipe(Effect.provide(NodeFileSystem.layer), Effect.scoped),
  )
})
