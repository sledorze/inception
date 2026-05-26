/**
 * Acceptance test for P-infra-coupling-detection.
 *
 * Verifies dep-cruiser catches storage-infrastructure imports
 * (better-sqlite3, node:fs, node:child_process) in non-adapter code
 * (domain/, application/, ports/).
 *
 * Guard-fire approach:
 *   - Write a synthetic violating file to domain/ at test time.
 *   - Run dep-cruiser and expect a violation (the rule must fire).
 *   - Confirm compliant files are still clean.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const DEPCRUISE_BIN = join(REPO_ROOT, 'node_modules', '.bin', 'depcruise')
const DEP_CONFIG = join(REPO_ROOT, '.dependency-cruiser.cjs')
const VIOLATION_FILE = join(REPO_ROOT, 'packages', 'host', 'src', 'domain', '_infra_coupling_test_DONOTCOMMIT.ts')

function cruise(paths: string[]): { exitCode: number; stdout: string } {
  const result = spawnSync(DEPCRUISE_BIN, ['--validate', DEP_CONFIG, '--output-type', 'err', ...paths], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  return { exitCode: result.status ?? 1, stdout: (result.stdout ?? '') + (result.stderr ?? '') }
}

describe('infra-coupling-detection dep-cruiser rule (P-infra-coupling-detection)', () => {
  beforeAll(() => {
    mkdirSync(join(REPO_ROOT, 'packages', 'host', 'src', 'domain'), { recursive: true })
    writeFileSync(
      VIOLATION_FILE,
      // Synthetic violation: domain importing file-system infra directly.
      "import { readFileSync } from 'node:fs'\nexport const _testOnlyViolation = readFileSync\n",
    )
  })

  afterAll(() => {
    rmSync(VIOLATION_FILE, { force: true })
  })

  it('dep-cruiser flags domain importing node:fs (synthetic violation)', () => {
    const { exitCode, stdout } = cruise([VIOLATION_FILE])
    expect(exitCode, `expected violation but dep-cruiser exited 0. stdout:\n${stdout}`).not.toBe(0)
  })

  it('domain files without infra imports are clean', () => {
    const { exitCode } = cruise(['packages/host/src/domain/ids.ts'])
    expect(exitCode).toBe(0)
  })

  it('driven adapters importing node:fs remain allowed', () => {
    const { exitCode } = cruise(['packages/host/src/adapters/driven/SqliteEventStore.ts'])
    expect(exitCode).toBe(0)
  })
})
