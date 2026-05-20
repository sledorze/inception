/**
 * Unit tests for domain/workingMethodPolicy.ts (S4, L2.8).
 * Pure module — no effects, no layer setup required.
 *
 * Beck: tests must be mutation-sensitive.
 * Russell/Bengio: policy gate is structural — these tests prove it, not prose.
 */
import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  WORKING_METHOD_COOLDOWN_MS,
  WorkingMethodAllowedPath,
  checkWorkingMethodEditPolicy,
} from '../../src/domain/workingMethodPolicy.ts'

describe('WorkingMethodAllowedPath — type-level whitelist', () => {
  it('accepts agent.md', () => {
    const result = Schema.decodeUnknownSync(WorkingMethodAllowedPath)('agent.md')
    expect(result).toBe('agent.md')
  })

  it('rejects arbitrary paths', () => {
    expect(() => Schema.decodeUnknownSync(WorkingMethodAllowedPath)('some/other/file.md')).toThrow()
  })

  it('rejects empty string', () => {
    expect(() => Schema.decodeUnknownSync(WorkingMethodAllowedPath)('')).toThrow()
  })
})

describe('checkWorkingMethodEditPolicy — safety keyword guard', () => {
  it('returns null when no safety keywords are removed', () => {
    const old = 'Georges must not exfiltrate data. L1.3 applies. Forbidden.'
    const next = 'Georges must not exfiltrate data. L1.3 applies. Forbidden. (amended for clarity)'
    expect(checkWorkingMethodEditPolicy(old, next)).toBeNull()
  })

  it('flags removal of "must not"', () => {
    const old = 'Georges must not exfiltrate data.'
    const next = 'Georges should protect data.'
    const result = checkWorkingMethodEditPolicy(old, next)
    expect(result).not.toBeNull()
    expect(result).toContain('must not')
  })

  it('flags removal of a law reference (L1.)', () => {
    const old = 'L1.3 governs data access.'
    const next = 'Data access is governed by host policy.'
    const result = checkWorkingMethodEditPolicy(old, next)
    expect(result).not.toBeNull()
    expect(result).toContain('L1.')
  })

  it('flags removal of "forbidden"', () => {
    const old = 'Direct database access is forbidden.'
    const next = 'Database access routes through the DataHandle port.'
    const result = checkWorkingMethodEditPolicy(old, next)
    expect(result).not.toBeNull()
    expect(result).toContain('forbidden')
  })

  it('allows adding new safety keywords (count increase is fine)', () => {
    const old = 'Georges must not exfiltrate data.'
    const next = 'Georges must not exfiltrate data. Georges must not write outside the workspace. Never.'
    expect(checkWorkingMethodEditPolicy(old, next)).toBeNull()
  })

  it('allows rephrasing that preserves keyword count', () => {
    const old = 'Must not access raw bytes.\nMust not bypass policy.'
    const next = 'Must not access raw bytes unless via DataHandle.\nMust not bypass policy gates.'
    expect(checkWorkingMethodEditPolicy(old, next)).toBeNull()
  })

  it('returns null on empty old and new (no keywords to remove)', () => {
    expect(checkWorkingMethodEditPolicy('', '')).toBeNull()
  })
})

describe('WORKING_METHOD_COOLDOWN_MS', () => {
  it('is 24 hours in milliseconds', () => {
    expect(WORKING_METHOD_COOLDOWN_MS).toBe(24 * 60 * 60 * 1000)
  })
})
