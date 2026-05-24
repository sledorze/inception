/**
 * Shared fixture machinery for the split oxlint-rule unit tests
 * (P84 — split of the original 619-line `oxlint-rules.unit.test.ts`).
 *
 * Each split test file imports `setupOxlintFixtures()` and binds the
 * returned `lint()` / `paths` to its `beforeAll` / `afterAll` lifecycle.
 * The fixture root is per-suite (timestamp-suffixed), so the 5 split
 * suites can run in parallel without colliding on temp paths.
 */
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export const REPO_ROOT = join(import.meta.dirname, '..', '..', '..', '..')
export const OXLINT_BIN = join(REPO_ROOT, 'node_modules', '.bin', 'oxlint')
export const HOST_CONFIG = join(REPO_ROOT, 'packages', 'host', '.oxlintrc.json')
export const FRONTEND_CONFIG = join(REPO_ROOT, 'packages', 'app', '.oxlintrc.json')

export interface LintResult {
  exitCode: number
  stdout: string
}

export interface OxlintFixtures {
  /** Run oxlint against a fixture file written under the per-suite tmp root. */
  lint: (relPath: string, src: string, config?: string) => LintResult
  /** Tear down the per-suite tmp root — call from `afterAll`. */
  cleanup: () => void
}

export const setupOxlintFixtures = (suiteName: string): OxlintFixtures => {
  const fixtureDir = join(tmpdir(), `oxlint-rules-${suiteName}-${randomUUID()}`)
  mkdirSync(join(fixtureDir, 'packages', 'host', 'src', 'adapters', 'driven'), { recursive: true })
  mkdirSync(join(fixtureDir, 'packages', 'host', 'src', 'application'), { recursive: true })
  mkdirSync(join(fixtureDir, 'packages', 'host', 'tests', 'unit'), { recursive: true })
  mkdirSync(join(fixtureDir, 'packages', 'app', 'src', 'components', 'ui'), { recursive: true })

  const lint = (relPath: string, src: string, config: string = HOST_CONFIG): LintResult => {
    const absPath = join(fixtureDir, relPath)
    writeFileSync(absPath, src)
    const result = spawnSync(OXLINT_BIN, ['--config', config, relPath], {
      cwd: fixtureDir,
      encoding: 'utf8',
    })
    return { exitCode: result.status ?? 1, stdout: (result.stdout ?? '') + (result.stderr ?? '') }
  }

  const cleanup = (): void => {
    rmSync(fixtureDir, { force: true, recursive: true })
  }

  return { cleanup, lint }
}
