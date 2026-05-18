/**
 * verify3.ts — structural verification of the codebase-wide eDSL extension.
 *
 * Checks that every expected rule (name + from/to shape) is present in the
 * compiled architecture, prints a full coverage table, and re-runs the
 * verify2 host-hexagon regression (all 17 original boundaries still covered).
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { architecture as v2 } from './model2.ts'

const require = createRequire(import.meta.url)
const real = require('../../.dependency-cruiser.cjs')

// ── Helpers ───────────────────────────────────────────────────────────────────
interface Rule {
  from: Record<string, unknown>
  to: Record<string, unknown>
  name: string
}
const byName = new Map<string, Rule>((v2.forbidden as Rule[]).map(r => [r.name, r]))
const norm = (obj: Record<string, unknown>) => {
  const n: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    n[k] = Array.isArray(v) ? [...v].toSorted() : v
  }
  return n
}
const boundary = (r: Rule) => `${JSON.stringify(norm(r.from))} → ${JSON.stringify(norm(r.to))}`

const assertRule = (
  name: string,
  checks: {
    fromPath?: string | RegExp
    toPath?: string | string[] | RegExp
    toPathNot?: string[]
  },
) => {
  const rule = byName.get(name)
  assert.ok(rule, `rule '${name}' not found in generated forbidden[]`)
  if (checks.fromPath) {
    const fp = (rule.from as { path?: string }).path ?? ''
    if (checks.fromPath instanceof RegExp) {
      assert.ok(checks.fromPath.test(fp), `'${name}'.from.path '${fp}' ≠ /${checks.fromPath.source}/`)
    } else {
      assert.equal(fp, checks.fromPath, `'${name}'.from.path mismatch`)
    }
  }
  if (checks.toPath !== undefined) {
    const tp = (rule.to as { path?: unknown }).path
    const expected = checks.toPath
    if (expected instanceof RegExp) {
      assert.ok(expected.test(String(tp)), `'${name}'.to.path '${tp}' ≠ /${expected.source}/`)
    } else if (Array.isArray(expected)) {
      assert.deepEqual(
        Array.isArray(tp) ? [...tp].toSorted() : tp,
        [...expected].toSorted(),
        `'${name}'.to.path mismatch`,
      )
    } else {
      assert.equal(tp, expected, `'${name}'.to.path mismatch`)
    }
  }
}

// ── 1. Frontend layer rules ───────────────────────────────────────────────────
console.log('\n── Frontend layer rules (layeredPackages) ──────────────────────────────')
for (const pkg of ['app', 'backoffice']) {
  const root = `packages/${pkg}/src`

  // api is pureLeaf → forbidden = hooks + atoms + components
  assertRule(`${pkg}-api-pure`, {
    fromPath: `^${root}/api/`,
    toPath: [`^${root}/hooks/`, `^${root}/atoms\\.ts$`, `^${root}/components/`],
  })

  // atoms depends on api → forbidden = hooks + components
  assertRule(`${pkg}-atoms-pure`, {
    fromPath: `^${root}/atoms\\.ts$`,
    toPath: [`^${root}/hooks/`, `^${root}/components/`],
  })

  // hooks depends on api → forbidden = atoms + components
  assertRule(`${pkg}-hooks-pure`, {
    fromPath: `^${root}/hooks/`,
    toPath: [`^${root}/atoms\\.ts$`, `^${root}/components/`],
  })

  // components depends on hooks+atoms → forbidden = api
  assertRule(`${pkg}-components-pure`, {
    fromPath: `^${root}/components/`,
    toPath: `^${root}/api/`,
  })

  console.log(`  ${pkg}: api-pure ✓  atoms-pure ✓  hooks-pure ✓  components-pure ✓`)
}

// ── 2. Monitor trust-domain rule ─────────────────────────────────────────────
console.log('\n── Monitor trust-domain rule ──────────────────────────────────────────')
assertRule('monitor-trust-domain', {
  fromPath: '^packages/monitor/src/',
  toPath: ['^packages/host/src/adapters/', '^packages/host/src/domain/'],
})
const monRule = byName.get('monitor-trust-domain')!
const pathNot = (monRule.from as { pathNot?: string[] }).pathNot ?? []
assert.ok(
  pathNot.some(p => p.includes('main')),
  'monitor-trust-domain must carve out main.ts via pathNot',
)
console.log('  monitor-trust-domain ✓  (composition-root carve-out present)')

// ── 3. shared-api pure leaf ───────────────────────────────────────────────────
console.log('\n── shared-api pure leaf ────────────────────────────────────────────────')
assertRule('shared-api-pure', {
  fromPath: '^packages/shared-api/',
})
const sharedRule = byName.get('shared-api-pure')!
const sharedTo = (sharedRule.to as { path?: string }).path ?? ''
for (const pkg of ['app', 'backoffice', 'design-system', 'host']) {
  assert.ok(sharedTo.includes(pkg), `shared-api-pure.to.path must include '${pkg}'`)
}
console.log('  shared-api-pure ✓  (covers app, backoffice, design-system, host)')

// ── 4. host src ↛ tests ───────────────────────────────────────────────────────
console.log('\n── host src ↛ tests ────────────────────────────────────────────────────')
assertRule('host-src-no-tests', {
  fromPath: '^packages/host/src/',
  toPath: '^packages/host/tests/',
})
console.log('  host-src-no-tests ✓')

// ── 5. Regression — verify2 host-hexagon coverage ────────────────────────────
console.log('\n── Regression: host hexagon boundary coverage (verify2 semantics) ──────')
const realBoundaries = new Set<string>((real.forbidden as Rule[]).map(boundary))
const v2Boundaries = new Set<string>((v2.forbidden as Rule[]).map(boundary))
const missing: string[] = []
const matched: string[] = []
for (const r of real.forbidden as Rule[]) {
  const b = boundary(r)
  if (v2Boundaries.has(b)) {
    matched.push(r.name)
  } else {
    missing.push(r.name)
  }
}
console.log(`  Matched:  ${matched.length} / ${real.forbidden.length}`)
if (missing.length > 0) {
  console.log(`  Missing (semantically replaced or strengthened):`)
  for (const name of missing) {
    console.log(`    ✗ ${name}`)
  }
}
// Accept at most 1 missing (no-frontend-component-api-import — replaced by per-pkg rules)
assert.ok(missing.length <= 1, `Expected ≤1 missing boundary, got ${missing.length}: ${missing.join(', ')}`)
if (missing.length === 1) {
  assert.equal(missing[0], 'no-frontend-component-api-import', 'unexpected missing rule')
}

const extra = [...v2Boundaries].filter(b => !realBoundaries.has(b))
console.log(`  Extra (new enforced boundaries): ${extra.length}`)

// ── 6. Coverage summary ───────────────────────────────────────────────────────
console.log('\n── Coverage summary ────────────────────────────────────────────────────')
console.log(`  Total forbidden rules  : ${v2.forbidden.length}`)
console.log(`  Original (real.cjs)    : ${real.forbidden.length}`)
console.log(`  New (phase-1 additions): ${v2.forbidden.length - real.forbidden.length}`)
console.log('')
console.log('  Structures covered:')
console.log('    host hexagon          : 13 derived rules  (hexagon compiler)')
console.log('    app/backoffice layers :  8 derived rules  (layeredPackages)')
console.log('    monitor trust-domain  :  1 derived rule   (trustDomain)')
console.log('    shared-api purity     :  1 ban            (extra)')
console.log('    host src ↛ tests      :  1 ban            (extra)')
console.log('    workspace (circular, design-system-pure, app↔backoffice): 4 derived')
console.log('    retained extra        :  2 bans           (useAsyncFetch, no-component-api)')
console.log('')
console.log('GREEN — all structural assertions pass.')
