#!/usr/bin/env node
/**
 * Print the mutation score from `reports/mutation/mutation.json` to stdout.
 *
 * Stryker's `json` reporter emits a per-file mutation report that follows the
 * mutation-testing-report-schema (no top-level mutationScore field). This
 * helper aggregates mutants across all files and computes:
 *
 *   mutationScore = (killed + timeout) / (killed + survived + timeout + runtimeError) * 100
 *
 * NoCoverage and Ignored mutants are excluded from the denominator (consistent
 * with Stryker's own dashboard). Output is the integer percentage, or "-1" if
 * the report has no testable mutants.
 *
 * Used by `scripts/loop-health.sh` L3 (P78 / 17.7c) and by the adversarial
 * acceptance test in `packages/host/tests/unit/loopHealthScript.unit.test.ts`.
 */
import { readFileSync } from 'node:fs'
import process from 'node:process'

const path = process.argv[2] ?? 'reports/mutation/mutation.json'

const raw = readFileSync(path, 'utf8')
const report = JSON.parse(raw)

const counts = { killed: 0, runtimeError: 0, survived: 0, timeout: 0 }
const files = report.files ?? {}
for (const file of Object.values(files)) {
  for (const mutant of file.mutants ?? []) {
    if (mutant.status === 'Killed') {
      counts.killed += 1
    } else if (mutant.status === 'Survived') {
      counts.survived += 1
    } else if (mutant.status === 'Timeout') {
      counts.timeout += 1
    } else if (mutant.status === 'RuntimeError') {
      counts.runtimeError += 1
    }
  }
}

const denom = counts.killed + counts.survived + counts.timeout + counts.runtimeError
const score = denom === 0 ? -1 : Math.round(((counts.killed + counts.timeout) / denom) * 100)
process.stdout.write(String(score))
