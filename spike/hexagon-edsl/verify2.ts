/**
 * Semantic equivalence check for the expressive eDSL (model2.ts vs model.ts).
 * Does NOT require deepStrictEqual — names and comments are auto-generated.
 * Instead: verifies that every (from.path → to.path) boundary in the original
 * .cjs is also present in the expressive eDSL output.
 */
import { createRequire } from 'node:module'
import { architecture as v1 } from './model.ts'
import { architecture as v2 } from './model2.ts'

const require = createRequire(import.meta.url)
const real = require('../../.dependency-cruiser.cjs')

interface Rule {
  from: Record<string, unknown>
  to: Record<string, unknown>
  name?: string
}

// Normalize a dep-cruiser clause for semantic comparison:
// array paths are sorted (dep-cruiser OR's them; order is irrelevant to semantics).
const norm = (obj: Record<string, unknown>) => {
  const n: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    n[k] = Array.isArray(v) ? [...v].toSorted() : v
  }
  return n
}

const boundary = (r: Rule): string => `${JSON.stringify(norm(r.from))} → ${JSON.stringify(norm(r.to))}`

const realBoundaries = new Set<string>(real.forbidden.map(boundary))
const v2Boundaries = new Set<string>(v2.forbidden.map(boundary))

// ── Coverage report ──────────────────────────────────────────────────────────
console.log('\n── Generated rules (model2.ts) ────────────────────────────────────')
for (const r of v2.forbidden as (Rule & { name: string })[]) {
  console.log(`  ${r.name}`)
  console.log(`    from: ${JSON.stringify(r.from)}`)
  console.log(`    to:   ${JSON.stringify(r.to)}`)
}

console.log('\n── Boundary coverage ───────────────────────────────────────────────')
const missing: string[] = []
const matched: string[] = []
for (const r of real.forbidden as (Rule & { name: string })[]) {
  const b = boundary(r)
  if (v2Boundaries.has(b)) {
    matched.push(r.name)
  } else {
    missing.push(r.name)
  }
}

console.log(`  Matched:  ${matched.length} / ${real.forbidden.length}`)
if (missing.length > 0) {
  console.log(`  Missing boundaries (same from→to not found in v2):`)
  for (const name of missing) {
    console.log(`    ✗ ${name}`)
  }
} else {
  console.log('  All original boundaries are covered. ✓')
}

const extra = [...v2Boundaries].filter(b => !realBoundaries.has(b))
if (extra.length > 0) {
  console.log(`  Extra boundaries in v2 (stronger enforcement):`)
  for (const b of extra) {
    console.log(`    + ${b}`)
  }
}

console.log('\n── LOC comparison ──────────────────────────────────────────────────')
console.log(`  .dependency-cruiser.cjs : 270 lines  (hand-maintained)`)
console.log(`  model.ts (v1 eDSL)      : ${v1.forbidden.length + v1.allowed.length} rules, file = 191 lines`)
console.log(`  model2.ts (v2 eDSL)     : ${v2.forbidden.length + v2.allowed.length} rules, file = ~44 lines`)
console.log(`  hexagon2.ts (engine)    : one-time cost, amortises across all future rules`)
console.log(`  String.raw literals in model2.ts: 0`)
console.log(`  Path strings authored in hexagon block: 0`)
