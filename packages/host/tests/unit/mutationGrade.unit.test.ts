/**
 * Unit tests for the pure L3 helpers in `application/helpers/mutationGrade.ts`.
 * Mirrors `scripts/stryker-mutation-score.mjs` + `grade-mutation-score.mjs`
 * so the migration to a typed Workflow step preserves the shell script's
 * verdict on every fixture.
 */
import { describe, expect, it } from 'vitest'
import { computeMutationScore, gradeMutationScore } from '../../src/domain/mutationGrade.ts'

describe('computeMutationScore', () => {
  it('returns -1 when there are no testable mutants', () => {
    expect(computeMutationScore({})).toBe(-1)
    expect(computeMutationScore({ files: {} })).toBe(-1)
    expect(computeMutationScore({ files: { a: { mutants: [{ status: 'NoCoverage' }] } } })).toBe(-1)
  })

  it('counts Killed + Timeout as kills; Killed/Survived/Timeout/RuntimeError as denominator', () => {
    const report = {
      files: {
        a: {
          mutants: [
            { status: 'Killed' },
            { status: 'Killed' },
            { status: 'Timeout' },
            { status: 'Survived' },
            { status: 'RuntimeError' },
            { status: 'NoCoverage' },
            { status: 'Ignored' },
          ],
        },
      },
    }
    // kills = 3, denom = 5, score = 60
    expect(computeMutationScore(report)).toBe(60)
  })

  it('aggregates across files', () => {
    const report = {
      files: {
        a: { mutants: [{ status: 'Killed' }, { status: 'Survived' }] },
        b: { mutants: [{ status: 'Killed' }, { status: 'Killed' }] },
      },
    }
    // 3 / 4 = 75
    expect(computeMutationScore(report)).toBe(75)
  })
})

describe('gradeMutationScore', () => {
  it('returns auto-fail when score < 60', () => {
    expect(gradeMutationScore({ ageDays: 0, score: 0 })).toBe('auto-fail')
    expect(gradeMutationScore({ ageDays: 0, score: 59 })).toBe('auto-fail')
  })

  it('returns hybrid-low when 60 ≤ score < 80', () => {
    expect(gradeMutationScore({ ageDays: 0, score: 60 })).toBe('hybrid-low')
    expect(gradeMutationScore({ ageDays: 0, score: 79 })).toBe('hybrid-low')
  })

  it('returns hybrid-low when no testable mutants (score = -1)', () => {
    expect(gradeMutationScore({ ageDays: 0, score: -1 })).toBe('hybrid-low')
  })

  it('returns hybrid-stale when score is healthy but artifact > 7 days old', () => {
    expect(gradeMutationScore({ ageDays: 8, score: 90 })).toBe('hybrid-stale')
  })

  it('returns pass-auto only when score ≥ 80 and artifact ≤ 7 days', () => {
    expect(gradeMutationScore({ ageDays: 7, score: 80 })).toBe('pass-auto')
    expect(gradeMutationScore({ ageDays: 0, score: 100 })).toBe('pass-auto')
  })

  it('auto-fail takes precedence over staleness', () => {
    expect(gradeMutationScore({ ageDays: 365, score: 30 })).toBe('auto-fail')
  })
})
