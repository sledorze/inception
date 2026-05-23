/**
 * Acceptance test for PAIN `dep-cruiser-workspace-alias-resolution-gap`.
 *
 * Without `tsConfig` wired into `options`, dep-cruiser cannot resolve
 * `@app/*` workspace aliases — they show up as `couldNotResolve: true`
 * with `dependencyTypes: ['unknown']`. Cross-package rules with
 * `to: { path: '^packages/...' }` then never match (the dep's
 * `resolved` field is the verbatim module specifier, not a packages
 * path) and the deny-by-default contract silently no-ops.
 *
 * GREEN target: the compiled architecture wires
 *   options.tsConfig.fileName = 'tsconfig.deps-cruiser.json'
 * and that file exists at the repo root with `paths` mapping `@app/*`.
 * With this in place, `pnpm deps:check` actually rejects unauthorized
 * cross-package imports (verified manually + via the synthetic
 * `host → @app/design-system/button` violation called out in the
 * commit message).
 *
 * This test pins the WIRING; the full end-to-end guard-fire proof is
 * the synthetic-violation walk-through documented on the PR.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { architecture } from '../src/model.ts'

describe('dep-cruiser workspace-alias resolution', () => {
  it('wires `options.tsConfig.fileName` to a real file', () => {
    const tsConfig = architecture.options.tsConfig as { fileName?: string } | undefined
    expect(tsConfig?.fileName, 'options.tsConfig.fileName must be set').toBeDefined()
    expect(existsSync(tsConfig?.fileName ?? ''), `tsconfig file must exist: ${tsConfig?.fileName}`).toBe(true)
  })

  it('the tsconfig declares `paths` covering every workspace package', () => {
    const tsConfig = architecture.options.tsConfig as { fileName: string }
    const raw = readFileSync(tsConfig.fileName, 'utf8')
    // Strip JSONC comments before parsing.
    const stripped = raw.replaceAll(/\/\*[\s\S]*?\*\//gu, '').replaceAll(/^\s*\/\/.*$/gmu, '')
    const json = JSON.parse(stripped) as { compilerOptions?: { paths?: Record<string, readonly string[]> } }
    const paths = json.compilerOptions?.paths ?? {}
    // Every workspace package must have at least one path entry —
    // otherwise its aliased imports stay unresolved and cross-package
    // rules cannot enforce against them.
    for (const pkg of ['host', 'app', 'backoffice', 'design-system', 'shared-api', 'monitor']) {
      const hasEntry = Object.keys(paths).some(k => k === `@app/${pkg}` || k === `@app/${pkg}/*`)
      expect(hasEntry, `tsconfig.deps-cruiser.json must declare paths for @app/${pkg}`).toBe(true)
    }
  })

  it('the npm/node permit excludes `@app/*` and `packages/` (deny-by-default contract)', () => {
    // Sanity-check the regex shape: once `@app/foo` resolves to
    // `packages/foo/...`, the npm permit's `to.path` must NOT match
    // those resolved paths — otherwise unauthorized cross-package
    // imports would be re-permitted.
    const npmEntry = architecture.allowed.find(e => {
      const to = e.to as { path?: string }
      return typeof to.path === 'string' && to.path.includes('node_modules')
    })
    expect(npmEntry).toBeDefined()
    const to = npmEntry?.to as { path: string }
    const re = new RegExp(to.path, 'u')
    expect(re.test('@app/design-system/button'), 'npm permit must not match @app/* module strings').toBeFalsy()
    expect(
      re.test('packages/design-system/src/button.tsx'),
      'npm permit must not match packages/ resolved paths',
    ).toBeFalsy()
    // Sanity: real npm modules + Node built-ins still permitted.
    expect(re.test('effect'), 'npm permit must match bare npm names').toBe(true)
    expect(re.test('@radix-ui/react-tooltip'), 'npm permit must match scoped non-@app packages').toBe(true)
    expect(re.test('node:fs'), 'npm permit must match node: built-ins').toBe(true)
  })
})
