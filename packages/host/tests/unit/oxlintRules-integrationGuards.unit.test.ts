/**
 * P84 split (3/5) of the original `oxlint-rules.unit.test.ts`:
 * acceptance gates that lock down what integration test files may import
 * (P12 — no bare `'vitest'`; P13 — no `node:os` / `node:path` / `node:crypto`)
 * and what `src/` may do (P20 — no `process.env[`).
 *
 * These are repo-level grep assertions, so they don't depend on the
 * per-suite tmp fixture — they only need REPO_ROOT.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from '@effect/vitest'
import { REPO_ROOT } from '../helpers/oxlintFixtures.ts'

describe("P12 — bare 'vitest' imports in integration test files (acceptance)", () => {
  it("no integration test file imports from bare 'vitest'", () => {
    const result = spawnSync(
      'grep',
      ['--include=*.integration.test.ts', '-r', '-l', "from 'vitest'", join(REPO_ROOT, 'packages', 'host', 'tests')],
      { encoding: 'utf8' },
    )
    expect(result.stdout.trim()).toBe('')
  })
})

describe('P13 — node:os / node:path / node:crypto imports in integration tests (acceptance)', () => {
  it('no integration test file imports from node:os, node:path, or node:crypto', () => {
    const result = spawnSync(
      'grep',
      [
        '--include=*.integration.test.ts',
        '-r',
        '-l',
        '-e',
        "from 'node:os'",
        '-e',
        "from 'node:path'",
        '-e',
        "from 'node:crypto'",
        join(REPO_ROOT, 'packages', 'host', 'tests'),
      ],
      { encoding: 'utf8' },
    )
    expect(result.stdout.trim()).toBe('')
  })
})

describe('P20 — process.env access banned in packages/host/src/ (acceptance)', () => {
  it('no process.env[ access anywhere in src/', () => {
    const result = spawnSync(
      'grep',
      ['-rln', '--include=*.ts', String.raw`process.env\[`, join(REPO_ROOT, 'packages', 'host', 'src')],
      { encoding: 'utf8' },
    )
    expect(result.stdout.trim()).toBe('')
  })
})
