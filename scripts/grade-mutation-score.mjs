#!/usr/bin/env node
/**
 * Grade a Stryker mutation score against the L3 thresholds (P78 / 17.7c).
 *
 * Usage:  node scripts/grade-mutation-score.mjs <score> <ageDays>
 * Stdout: one of `pass-auto`, `hybrid-low`, `hybrid-stale`, `auto-fail`.
 * Exit:   0 on pass/hybrid (advisory); 1 on auto-fail.
 *
 * Pure logic exported as `gradeMutationScore({ score, ageDays })`. Stryker's
 * default thresholds map: ≥80 high, ≥60 low. We map to the loop-health
 * severity taxonomy:
 *
 *   score < 60     → auto-fail   (AUTO red, exit 1)
 *   60 ≤ score < 80 OR
 *     ageDays > 7  → hybrid-(low|stale)  (HYBRID red, exit 0)
 *   score ≥ 80     → pass-auto   (AUTO green, exit 0)
 *
 * Negative `score` means the report exists but no testable mutants were
 * present; treated as `hybrid-low` (the user needs to investigate).
 */
import process from 'node:process'

/**
 * @param {{ score: number, ageDays: number }} input
 * @returns {'pass-auto' | 'hybrid-low' | 'hybrid-stale' | 'auto-fail'}
 */
export const gradeMutationScore = ({ score, ageDays }) => {
  if (score < 0) {
    return 'hybrid-low'
  }
  if (score < 60) {
    return 'auto-fail'
  }
  if (ageDays > 7) {
    return 'hybrid-stale'
  }
  if (score < 80) {
    return 'hybrid-low'
  }
  return 'pass-auto'
}

// ── CLI bridge ─────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const score = Number(process.argv[2] ?? '-1')
  const ageDays = Number(process.argv[3] ?? '0')
  const grade = gradeMutationScore({ ageDays, score })
  process.stdout.write(grade)
  process.exit(grade === 'auto-fail' ? 1 : 0)
}
