/**
 * Pure helpers for the L3 Assessment-Frame loop (TODO 17.5).
 *
 * Two pieces of policy migrated from `scripts/stryker-mutation-score.mjs`
 * + `scripts/grade-mutation-score.mjs` so the Workflow AUTO step computes
 * its own verdict without shelling out (PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor` only covers the
 * `pnpm deps:check` half of L3; this half is filesystem-only).
 *
 * `computeMutationScore` aggregates Stryker's mutation-testing-report-schema:
 *   mutationScore = (killed + timeout) /
 *                   (killed + survived + timeout + runtimeError) * 100
 * `NoCoverage` and `Ignored` mutants are excluded from the denominator
 * (matches Stryker's own dashboard).
 *
 * `gradeMutationScore` maps (score, ageDays) → one of four grades:
 *   score < 60     → 'auto-fail'   (AUTO red — pre-push fails)
 *   60 ≤ score < 80 OR ageDays > 7 → 'hybrid-low' | 'hybrid-stale'
 *   score ≥ 80     → 'pass-auto'
 * Negative `score` (no testable mutants) → 'hybrid-low'.
 */

const KILL_STATUSES = new Set(['Killed', 'Timeout'])
const TESTABLE_STATUSES = new Set(['Killed', 'Survived', 'Timeout', 'RuntimeError'])

export type StrykerReport = {
  readonly files?: Record<string, { readonly mutants?: ReadonlyArray<{ readonly status: string }> }>
}

export const computeMutationScore = (report: StrykerReport): number => {
  let killed = 0
  let denom = 0
  for (const file of Object.values(report.files ?? {})) {
    for (const mutant of file.mutants ?? []) {
      if (TESTABLE_STATUSES.has(mutant.status)) {
        denom += 1
        if (KILL_STATUSES.has(mutant.status)) {
          killed += 1
        }
      }
    }
  }
  return denom === 0 ? -1 : Math.round((killed / denom) * 100)
}

export type MutationGrade = 'pass-auto' | 'hybrid-low' | 'hybrid-stale' | 'auto-fail'

export const gradeMutationScore = ({ score, ageDays }: { score: number; ageDays: number }): MutationGrade => {
  if (score >= 0 && score < 60) {
    return 'auto-fail'
  }
  if (score < 0) {
    return 'hybrid-low'
  }
  if (ageDays > 7) {
    return 'hybrid-stale'
  }
  if (score < 80) {
    return 'hybrid-low'
  }
  return 'pass-auto'
}
