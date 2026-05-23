/**
 * Acceptance tests for the loop-health helper scripts (P78 / 17.7d).
 *
 * The L2 (hunt-log) and L3 (mutation-score) signals in `scripts/loop-health.sh`
 * are now produced by three pure helpers under `scripts/`:
 *
 *   parse-hunt-log.mjs        — body string → { kind, outputs?, high?, total? }
 *   stryker-mutation-score.mjs — Stryker JSON → integer mutation score 0..100
 *   grade-mutation-score.mjs  — score + ageDays → pass-auto | hybrid-* | auto-fail
 *
 * The helpers ship a default export for CLI use and a named pure function for
 * tests. These cases cover every classification branch the bash script's
 * `case` statements depend on — including the two adversarial scenarios from
 * the P78 PAIN body itself:
 *
 *   (a) a fake hunt commit with "hunt" in the message but no high-quality
 *       output → parser returns `missing` / `empty` / `low-quality`.
 *   (b) a `tests/laws/` tree of 40 empty .spec.ts files → mutation score
 *       drops because the empty tests kill no mutants → score < 60 grades
 *       to `auto-fail`.
 */
import { describe, expect, it } from '@effect/vitest'
import { parseHuntLog } from '../../../../scripts/parse-hunt-log.mjs'
import { gradeMutationScore } from '../../../../scripts/grade-mutation-score.mjs'
import { computeMutationScore } from '../../../../scripts/stryker-mutation-score.mjs'

// ─── parse-hunt-log.mjs ─────────────────────────────────────────────────────

describe('parseHuntLog — P78 / 17.7b', () => {
  it("returns 'missing' when no 'hunt-log:' line is present (P78 adversarial (a))", () => {
    const body = `chore(hunt): scanned the repo

    Looked around. Nothing actionable today.`
    expect(parseHuntLog(body).kind).toBe('missing')
  })

  it("returns 'unparseable' when the JSON after 'hunt-log:' is invalid", () => {
    const body = `feat(x): change\n\nhunt-log: not json at all`
    expect(parseHuntLog(body).kind).toBe('unparseable')
  })

  it("returns 'empty' when outputs[] is the empty array", () => {
    const body = `feat(x): change\n\nhunt-log: {"outputs": []}`
    expect(parseHuntLog(body).kind).toBe('empty')
  })

  it("returns 'low-quality' when outputs are all PAIN-only / none", () => {
    const body = `feat(x): change\n\nhunt-log: {"outputs": ["PAIN-only", "none"]}`
    const result = parseHuntLog(body)
    expect(result.kind).toBe('low-quality')
    if (result.kind === 'low-quality') {
      expect(result.high).toBe(0)
      expect(result.total).toBe(2)
    }
  })

  it("returns 'quality' with high count when at least one non-low-quality output is present", () => {
    const body = `feat(x): change\n\nhunt-log: {"outputs": ["hook", "PAIN-only"]}`
    const result = parseHuntLog(body)
    expect(result.kind).toBe('quality')
    if (result.kind === 'quality') {
      expect(result.high).toBe(1)
      expect(result.total).toBe(2)
      expect(result.outputs).toEqual(['hook', 'PAIN-only'])
    }
  })

  it('accepts the frontmatter line embedded mid-body with surrounding whitespace', () => {
    const body = [
      'feat(x): change',
      '',
      'context lines',
      '   hunt-log: {"outputs": ["pattern"]}   ',
      '',
      'trailer',
    ].join('\n')
    expect(parseHuntLog(body).kind).toBe('quality')
  })
})

// ─── stryker-mutation-score.mjs ─────────────────────────────────────────────

describe('computeMutationScore — P78 / 17.7c', () => {
  it('returns -1 when no testable mutants are present', () => {
    expect(computeMutationScore({ files: {} })).toBe(-1)
  })

  it('counts Killed + Timeout as kills, ignores NoCoverage and Ignored', () => {
    const report = {
      files: {
        'a.ts': {
          mutants: [
            { status: 'Killed' },
            { status: 'Killed' },
            { status: 'Timeout' },
            { status: 'Survived' },
            { status: 'NoCoverage' },
            { status: 'Ignored' },
          ],
        },
      },
    }
    // 3 killed / 4 testable = 75
    expect(computeMutationScore(report)).toBe(75)
  })

  it('counts RuntimeError into the denominator but not the numerator', () => {
    const report = {
      files: {
        'a.ts': {
          mutants: [{ status: 'Killed' }, { status: 'RuntimeError' }],
        },
      },
    }
    // 1 killed / 2 testable = 50
    expect(computeMutationScore(report)).toBe(50)
  })

  it('P78 adversarial (b) — 40 empty spec files mean ~0% killed mutants', () => {
    // Simulating: every mutant survives because none of the 40 empty .spec.ts
    // files actually assert anything that would kill mutations.
    const empty40Survived = {
      files: {
        'mutated.ts': {
          mutants: Array.from({ length: 40 }, () => ({ status: 'Survived' })),
        },
      },
    }
    expect(computeMutationScore(empty40Survived)).toBe(0)
  })
})

// ─── grade-mutation-score.mjs ───────────────────────────────────────────────

describe('gradeMutationScore — P78 / 17.7c', () => {
  it('score ≥ 80 and fresh → pass-auto (AUTO green)', () => {
    expect(gradeMutationScore({ ageDays: 1, score: 85 })).toBe('pass-auto')
  })

  it('80 ≤ score but artifact > 7d old → hybrid-stale (HYBRID red)', () => {
    expect(gradeMutationScore({ ageDays: 8, score: 90 })).toBe('hybrid-stale')
  })

  it('60 ≤ score < 80 → hybrid-low (HYBRID red)', () => {
    expect(gradeMutationScore({ ageDays: 1, score: 75 })).toBe('hybrid-low')
  })

  it('P78 adversarial (b) — score < 60 → auto-fail (AUTO red, exits 1)', () => {
    expect(gradeMutationScore({ ageDays: 1, score: 30 })).toBe('auto-fail')
  })

  it("auto-fail takes precedence over stale artifact (don't mask red with yellow)", () => {
    expect(gradeMutationScore({ ageDays: 99, score: 0 })).toBe('auto-fail')
  })

  it('negative score (no testable mutants) → hybrid-low', () => {
    expect(gradeMutationScore({ ageDays: 1, score: -1 })).toBe('hybrid-low')
  })
})
