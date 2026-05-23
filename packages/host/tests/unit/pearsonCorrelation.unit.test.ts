/**
 * Pure unit tests for domain/pearsonCorrelation (R9, 17.3 slice C).
 */
import { describe, expect, it } from '@effect/vitest'
import { pearsonCorrelation } from '../../src/domain/pearsonCorrelation.ts'

describe('pearsonCorrelation', () => {
  it('returns +1 for a perfectly positive linear relationship', () => {
    const r = pearsonCorrelation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10])
    expect(r).not.toBeNull()
    expect(r!).toBeCloseTo(1, 9)
  })

  it('returns -1 for a perfectly negative linear relationship', () => {
    const r = pearsonCorrelation([1, 2, 3, 4, 5], [10, 8, 6, 4, 2])
    expect(r).not.toBeNull()
    expect(r!).toBeCloseTo(-1, 9)
  })

  it('returns 0 for an exactly orthogonal mean-centred relationship', () => {
    // mean(x)=0, mean(y)=0, cov = (-1)(-1) + (1)(-1) + (-1)(1) + (1)(1) = 0.
    const r = pearsonCorrelation([-1, 1, -1, 1], [-1, -1, 1, 1])
    expect(r).not.toBeNull()
    expect(Math.abs(r!)).toBeLessThan(1e-9)
  })

  it('returns null for sample size < 2', () => {
    expect(pearsonCorrelation([], [])).toBeNull()
    expect(pearsonCorrelation([1], [2])).toBeNull()
  })

  it('returns null when either series has zero variance', () => {
    expect(pearsonCorrelation([1, 1, 1], [1, 2, 3])).toBeNull()
    expect(pearsonCorrelation([1, 2, 3], [5, 5, 5])).toBeNull()
  })

  it('returns null when input arrays differ in length', () => {
    expect(pearsonCorrelation([1, 2, 3], [1, 2])).toBeNull()
  })

  it('returns a value below the R9 0.5 threshold for a known Goodhart sample', () => {
    // proxy (successRate) climbs every variant; acceptance is unrelated noise.
    const proxy = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]
    const accept = [0.7, 0.3, 0.8, 0.2, 0.9, 0.1, 0.85, 0.25, 0.6, 0.35]
    const r = pearsonCorrelation(proxy, accept)
    expect(r).not.toBeNull()
    expect(Math.abs(r!)).toBeLessThan(0.5)
  })
})
