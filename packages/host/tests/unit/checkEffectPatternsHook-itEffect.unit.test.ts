/**
 * Acceptance test for PAIN `test-pattern-it-effect-not-enforced`.
 *
 * The check-effect-patterns.sh pre-commit hook must reject a test file
 * that imports `it` from `@effect/vitest` but uses plain `it(...)` instead
 * of `it.effect(...)`. CLAUDE.md mandates `it.effect` whenever the
 * Effect-aware harness is loaded.
 */
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const REPO_ROOT = path.join(import.meta.dirname, '..', '..', '..', '..')
const HOOK = path.join(REPO_ROOT, '.claude/hooks/check-effect-patterns.sh')
// Path must live under packages/host/tests/ so the hook's path filter
// (matches `packages/host/tests/*.ts`) routes the fixture as a test file.
const TMP_REL = `packages/host/tests/.tmp-effect-pattern-hook-${randomUUID()}`
const TMP = path.join(REPO_ROOT, TMP_REL)

beforeAll(() => {
  mkdirSync(TMP, { recursive: true })
})
afterAll(() => {
  rmSync(TMP, { force: true, recursive: true })
})

const runHookOn = (filename: string, contents: string): { exitCode: number; stdout: string } => {
  const absPath = path.join(TMP, filename)
  writeFileSync(absPath, contents)
  // The hook expects a repo-relative file_path that matches its case filter.
  const relPath = path.join(TMP_REL, filename)
  const payload = JSON.stringify({ tool_input: { file_path: relPath } })
  const result = spawnSync('bash', [HOOK], { cwd: REPO_ROOT, encoding: 'utf8', input: payload })
  return { exitCode: result.status ?? -1, stdout: (result.stdout ?? '') + (result.stderr ?? '') }
}

describe('check-effect-patterns.sh — it.effect mandate (PAIN test-pattern-it-effect-not-enforced)', () => {
  it('flags `it(` in a file that imports `it` from `@effect/vitest`', () => {
    const { exitCode, stdout } = runHookOn(
      'bad.unit.test.ts',
      `import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'

describe('foo', () => {
  it('does a thing', async () => {
    await Promise.resolve(Effect.gen(function*() { return 1 }))
    expect(1).toBe(1)
  })
})
`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain('plain it(...) while importing it from')
  })

  it('accepts `it.effect(` in a file that imports `it` from `@effect/vitest`', () => {
    const { exitCode } = runHookOn(
      'good.unit.test.ts',
      `import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'

describe('foo', () => {
  it.effect('does a thing', () => Effect.gen(function*() {
    expect(1).toBe(1)
  }))
})
`,
    )
    expect(exitCode).toBe(0)
  })

  it('accepts plain `it(` when imported from `vitest` (non-Effect harness)', () => {
    const { exitCode } = runHookOn(
      'plain.unit.test.ts',
      `import { describe, expect, it } from 'vitest'

describe('foo', () => {
  it('does a thing', () => {
    expect(1).toBe(1)
  })
})
`,
    )
    expect(exitCode).toBe(0)
  })
})
