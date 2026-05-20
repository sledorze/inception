/**
 * Law L2.14 — Ports over Implementations.
 * "Every cross-boundary capability is consumed via a typed port. Ports come in two classes:
 *  driving ports (outside calls in) and driven ports (Host calls out). Concrete adapters
 *  are bound at boot."
 *
 * If-absent failure mode: every "we'll try this" becomes a refactor; primary/secondary
 * concerns leak into each other.
 *
 * Tests:
 *  1. ports/driving/ and ports/driven/ directories exist (hexagonal structure enforced).
 *  2. adapters/driving/ and adapters/driven/ directories exist.
 *  3. .dependency-cruiser.cjs exists with deny rules (enforced by dep-cruiser in CI).
 *  4. runtime/bind.ts exists (the composition root — adapters bound at boot only here).
 *  5. dep-cruiser finds zero boundary violations in packages/host/src/ (live structural check).
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const HOST_SRC = path.resolve(import.meta.dirname, '../../src')
const REPO = path.resolve(import.meta.dirname, '../../../..')

describe('L2.14 — Ports over Implementations', () => {
  it('ports/driving/ directory exists (inbound port layer)', () => {
    expect(fs.existsSync(path.join(HOST_SRC, 'ports', 'driving'))).toBe(true)
  })

  it('ports/driven/ directory exists (outbound port layer)', () => {
    expect(fs.existsSync(path.join(HOST_SRC, 'ports', 'driven'))).toBe(true)
  })

  it('adapters/driving/ directory exists (inbound adapter implementations)', () => {
    expect(fs.existsSync(path.join(HOST_SRC, 'adapters', 'driving'))).toBe(true)
  })

  it('adapters/driven/ directory exists (outbound adapter implementations)', () => {
    expect(fs.existsSync(path.join(HOST_SRC, 'adapters', 'driven'))).toBe(true)
  })

  it('runtime/bind.ts exists (the single composition root)', () => {
    expect(fs.existsSync(path.join(HOST_SRC, 'runtime', 'bind.ts'))).toBe(true)
  })

  it('.dependency-cruiser.cjs exists with deny rules (enforced in CI)', () => {
    const dcrc = path.join(REPO, '.dependency-cruiser.cjs')
    expect(fs.existsSync(dcrc), `Expected ${dcrc} to exist — dep-cruiser enforces L2.14 hex boundary`).toBe(true)
    // The .cjs file is a shim that loads the declarative arch-dsl model.
    // Verify it delegates to the model package; the model file holds the actual rules.
    const shim = fs.readFileSync(dcrc, 'utf-8')
    expect(shim, 'Expected .dependency-cruiser.cjs to require the arch-dsl model').toContain('arch-dsl')
    // The arch-dsl model file is the source of truth for all forbidden[] rules.
    const model = path.join(REPO, 'packages', 'arch-dsl', 'src', 'model.ts')
    expect(fs.existsSync(model), `Expected ${model} to exist — arch-dsl is the rules source`).toBe(true)
    const modelContent = fs.readFileSync(model, 'utf-8')
    expect(modelContent, 'Expected adapters/ boundary rule in arch-dsl model').toContain('adapters')
  })

  it('dep-cruiser finds zero boundary violations in packages/host/src/ (live enforcement)', () => {
    // Beck: a test that checks a file exists is weaker than one that exercises the check itself.
    // This test runs dep-cruiser against the host source tree and asserts exit code 0.
    // Any future boundary violation causes this test to fail with the specific rule name + path.
    const depcruiseBin = path.join(REPO, 'node_modules', '.bin', 'depcruise')
    const result = spawnSync(
      depcruiseBin,
      ['--validate', '.dependency-cruiser.cjs', '--output-type', 'json', 'packages/host/src/'],
      { cwd: REPO, encoding: 'utf-8' },
    )
    if (result.status !== 0) {
      try {
        const report = JSON.parse(result.stdout) as {
          summary: { violations: Array<{ from: string; to: string; rule: { name: string } }> }
        }
        const violations = report.summary?.violations ?? []
        const summary = violations
          .slice(0, 5)
          .map(v => `  [${v.rule.name}] ${v.from} → ${v.to}`)
          .join('\n')
        throw new Error(`dep-cruiser found ${violations.length} violation(s):\n${summary}`)
      } catch (e) {
        if (e instanceof SyntaxError) {
          throw new Error(`dep-cruiser failed: ${result.stderr || result.stdout}`)
        }
        throw e
      }
    }
    expect(result.status).toBe(0)
  })
})
