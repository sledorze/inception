/**
 * Unit tests for domain/identifiers — branded string types used in workflow schemas.
 */
import { describe, expect, it } from '@effect/vitest'
import { makeBriefRef, makeToolName, makeStepId, makeAttenuationRef } from '../../src/domain/identifiers.ts'

describe('identifiers', () => {
  it('makeBriefRef creates a branded string', () => {
    const ref = makeBriefRef('my-brief')
    expect(ref).toBe('my-brief')
  })

  it('makeToolName creates a branded string', () => {
    const name = makeToolName('open-pain-item')
    expect(name).toBe('open-pain-item')
  })

  it('makeStepId creates a branded string', () => {
    const id = makeStepId('step-1')
    expect(id).toBe('step-1')
  })

  it('makeAttenuationRef creates a branded string', () => {
    const ref = makeAttenuationRef('s1')
    expect(ref).toBe('s1')
  })
})
