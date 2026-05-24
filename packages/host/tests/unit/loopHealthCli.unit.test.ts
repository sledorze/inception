/**
 * Acceptance test for `packages/host/bin/loop-health.ts` CLI (TODO 17.5).
 *
 * Replaces `loopHealthScript.unit.test.ts` (which tested `scripts/loop-health.sh`).
 *
 * Contract pinned: the CLI exits 0 on a clean repo state (open PAIN backlog
 * within threshold, all L1–L7 workflows complete).
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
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
})
