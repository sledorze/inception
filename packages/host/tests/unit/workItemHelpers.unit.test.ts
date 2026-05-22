import { describe, expect, it } from 'vitest'
import { toEventSeverity } from '../../src/domain/workItemHelpers.ts'

describe('toEventSeverity', () => {
  it('maps "blocks work" → P0', () => {
    expect(toEventSeverity('blocks work')).toBe('P0')
  })

  it('maps "slows (...)" → P1', () => {
    expect(toEventSeverity('slows (this is the most common label)')).toBe('P1')
  })

  it('maps "annoys" and unknown labels → P2', () => {
    expect(toEventSeverity('annoys')).toBe('P2')
    expect(toEventSeverity('whatever')).toBe('P2')
    expect(toEventSeverity('')).toBe('P2')
  })

  it('is case-insensitive', () => {
    expect(toEventSeverity('Blocks Work')).toBe('P0')
    expect(toEventSeverity('SLOW')).toBe('P1')
  })
})
