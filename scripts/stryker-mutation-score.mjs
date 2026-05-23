#!/usr/bin/env node
/**
 * Compute the mutation score from a Stryker JSON report.
 *
 * Stryker's `json` reporter emits the standard mutation-testing-report-schema
 * (no top-level mutationScore field). This helper aggregates mutants across
 * all files and computes:
 *
 *   mutationScore = (killed + timeout) /
 *                   (killed + survived + timeout + runtimeError) * 100
 *
 * `NoCoverage` and `Ignored` mutants are excluded from the denominator
 * (consistent with Stryker's own dashboard). Output is the integer
 * percentage, or `-1` if the report has no testable mutants.
 *
 * Used by `scripts/loop-health.sh` L3 (P78 / 17.7c) and by the acceptance
 * test in `packages/host/tests/unit/loopHealthHelpers.unit.test.ts`.
 *
 * Pure logic exported as `computeMutationScore(report)` so the helper is
 * unit-testable without disk I/O.
 */
import { readFileSync } from 'node:fs'
import process from 'node:process'

const KILL_STATUSES = new Set(['Killed', 'Timeout'])
const TESTABLE_STATUSES = new Set(['Killed', 'Survived', 'Timeout', 'RuntimeError'])

/**
 * @param {{ files?: Record<string, { mutants?: { status: string }[] }> }} report
 * @returns {number} integer mutation score 0..100, or -1 if no testable mutants
 */
export const computeMutationScore = report => {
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

// ── CLI bridge ─────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const path = process.argv[2] ?? 'reports/mutation/mutation.json'
  const report = JSON.parse(readFileSync(path, 'utf8'))
  process.stdout.write(String(computeMutationScore(report)))
}
