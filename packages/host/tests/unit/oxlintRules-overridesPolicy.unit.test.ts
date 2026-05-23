/**
 * P84 split (4/5) of the original `oxlint-rules.unit.test.ts`:
 * P23 — oxlint override blocks are a closed allow-list. The intent is
 * that no silent "off" can be added without a test diff: each block's
 * file pattern, rule set, and per-rule severity is asserted.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@effect/vitest'
import { HOST_CONFIG, REPO_ROOT } from '../helpers/oxlintFixtures.ts'

const ALLOWED_OFF_PATHS = [
  '**/src/adapters/**/*.ts',
  '**/src/checks/**/*.ts',
  '**/src/runtime/**/*.ts',
  '**/src/main.ts',
] as const

describe('P23 — oxlint overrides are a closed list (acceptance)', () => {
  it('root config override count is exactly 1 — any new block must update this test', () => {
    const raw = readFileSync(join(REPO_ROOT, '.oxlintrc.json'), 'utf8')
    const config = JSON.parse(raw) as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    expect(config.overrides.length).toBe(1)
  })

  it('host config override count is exactly 5 — any new block must update this test', () => {
    const raw = readFileSync(HOST_CONFIG, 'utf8')
    const config = JSON.parse(raw) as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    expect(config.overrides.length).toBe(5)
  })

  it('the no-restricted-imports "off" override allow-list contains exactly the sanctioned paths', () => {
    const raw = readFileSync(HOST_CONFIG, 'utf8')
    const config = JSON.parse(raw) as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    const offOverrides = config.overrides.filter(o => o.rules['no-restricted-imports'] === 'off')
    expect(offOverrides.length).toBe(1)
    expect([...(offOverrides[0]?.files ?? [])].toSorted()).toEqual([...ALLOWED_OFF_PATHS].toSorted())
  })

  it('every host override block has exactly the expected rule names and severities — no silent "off" can be added', () => {
    const raw = readFileSync(HOST_CONFIG, 'utf8')
    const config = JSON.parse(raw) as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    const { overrides } = config
    const sev = (v: unknown): string => (Array.isArray(v) ? String(v[0]) : String(v))

    // Block 0: **/src/**/*.ts — effect-patterns + no-restricted-imports enforced
    const b0 = overrides[0]?.rules ?? {}
    expect(Object.keys(b0).toSorted()).toEqual([
      'effect-patterns/no-async-in-src',
      'effect-patterns/no-date-clock',
      'effect-patterns/no-inline-correlation-id',
      'effect-patterns/no-raw-promise',
      'effect-patterns/no-try-catch-in-src',
      'no-restricted-imports',
    ])
    expect(sev(b0['effect-patterns/no-async-in-src'])).toBe('error')
    expect(sev(b0['effect-patterns/no-date-clock'])).toBe('error')
    expect(sev(b0['effect-patterns/no-inline-correlation-id'])).toBe('error')
    expect(sev(b0['effect-patterns/no-raw-promise'])).toBe('error')
    expect(sev(b0['effect-patterns/no-try-catch-in-src'])).toBe('error')
    expect(sev(b0['no-restricted-imports'])).toBe('error')

    // Block 1: adapters/checks/runtime/main — no-restricted-imports off (sanctioned escape hatch)
    const b1 = overrides[1]?.rules ?? {}
    expect(Object.keys(b1).toSorted()).toEqual(['no-restricted-imports'])
    expect(sev(b1['no-restricted-imports'])).toBe('off')

    // Block 2: **/tests/**/*.ts — Effect test-discipline rules + barrel import ban enforced
    const b2 = overrides[2]?.rules ?? {}
    expect(Object.keys(b2).toSorted()).toEqual([
      'effect-patterns/no-date-clock',
      'effect-patterns/no-effect-gen-without-vitest',
      'effect-patterns/no-runpromise-in-tests',
      'no-restricted-imports',
    ])
    expect(sev(b2['effect-patterns/no-date-clock'])).toBe('error')
    expect(sev(b2['effect-patterns/no-effect-gen-without-vitest'])).toBe('error')
    expect(sev(b2['effect-patterns/no-runpromise-in-tests'])).toBe('error')
    expect(sev(b2['no-restricted-imports'])).toBe('error')

    // Block 3: **/tests/helpers/**/*.ts — one rule relaxed for Effect-native helpers
    const b3 = overrides[3]?.rules ?? {}
    expect(Object.keys(b3).toSorted()).toEqual(['effect-patterns/no-effect-gen-without-vitest'])
    expect(sev(b3['effect-patterns/no-effect-gen-without-vitest'])).toBe('off')

    // Block 4: oxlint-rules test file — no-date-clock off (legitimately uses new Date() to test the rule)
    const b4 = overrides[4]?.rules ?? {}
    expect(Object.keys(b4).toSorted()).toEqual(['effect-patterns/no-date-clock'])
    expect(sev(b4['effect-patterns/no-date-clock'])).toBe('off')
  })

  it('the effect-gen "off" override applies only to **/tests/helpers/**', () => {
    const raw = readFileSync(HOST_CONFIG, 'utf8')
    const config = JSON.parse(raw) as {
      overrides: { files: string[]; rules: Record<string, unknown> }[]
    }
    const helperOverrides = config.overrides.filter(
      o => o.rules['effect-patterns/no-effect-gen-without-vitest'] === 'off',
    )
    expect(helperOverrides.length).toBe(1)
    expect([...(helperOverrides[0]?.files ?? [])].toSorted()).toEqual(['**/tests/helpers/**/*.ts'])
  })
})
