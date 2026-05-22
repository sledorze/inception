/**
 * P84 split (1/5) of the original `oxlint-rules.unit.test.ts`:
 * the `no-restricted-imports` rule for `node:*` built-ins inside
 * `packages/host/src/`.
 */
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'
import { setupOxlintFixtures, type OxlintFixtures } from '../helpers/oxlintFixtures.ts'

let fx: OxlintFixtures
beforeAll(() => {
  fx = setupOxlintFixtures('nodeImports')
})
afterAll(() => {
  fx.cleanup()
})

const nodeImportProbes: { fn: string; module: string }[] = [
  { fn: 'readFileSync', module: 'node:fs' },
  { fn: 'readFile', module: 'node:fs/promises' },
  { fn: 'join', module: 'node:path' },
  { fn: 'execFile', module: 'node:child_process' },
  { fn: 'createServer', module: 'node:http' },
  { fn: 'fileURLToPath', module: 'node:url' },
]

describe('no-restricted-imports — node:* in packages/host/src/', () => {
  it.each(nodeImportProbes)('warns on $module import in src/', ({ fn, module }) => {
    const { exitCode, stdout } = fx.lint(
      `packages/host/src/application/probe_nri_${fn}.ts`,
      `import { ${fn} } from '${module}'\n`,
    )
    expect(exitCode).not.toBe(0)
    expect(stdout).toContain(module)
  })

  it('does NOT warn on node:* imports in tests/', () => {
    const { stdout } = fx.lint('packages/host/tests/unit/probe_nri.ts', `import { readFileSync } from 'node:fs'\n`)
    expect(stdout).not.toContain('no-restricted-imports')
  })
})
