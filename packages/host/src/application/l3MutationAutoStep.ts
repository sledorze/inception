/**
 * L3 Assessment-Frame AUTO step — bound effect for `host:l3-mutation`.
 *
 * Reads the Stryker mutation report via `MutationReport`; grades the
 * (score, ageDays) pair; lifts the verdict into `HostStepError | void`
 * (the channel `runStep`'s registry dispatcher expects).
 *
 * Pass/fail policy:
 *   - `pass-auto`     → unit (AUTO green)
 *   - `hybrid-low`    → unit (HYBRID — surfaced as a clue in a later HYBRID step)
 *   - `hybrid-stale`  → unit (HYBRID — stale artifact ≠ failing mutants)
 *   - `auto-fail`     → HostStepError (AUTO red — score < 60)
 *
 * Missing artifact → unit (HYBRID semantics; caller's loop fails on
 * absence via a separate clue rather than here). Mirrors the shell
 * script's behaviour: `loop-health.sh` emits `hybrid_red` (exit 0) when
 * `reports/mutation/mutation.json` is missing.
 *
 * Wired in `bind.ts` under `L3_MUTATION_KEY`.
 */
import { Effect } from 'effect'
import { gradeMutationScore } from '../domain/mutationGrade.ts'
import { MutationReport } from '../ports/driven/MutationReport.ts'
import { HostStepError } from '../ports/driven/HostStepRegistry.ts'

export const L3_MUTATION_KEY = 'host:l3-mutation' as const

export const l3MutationAutoStep: Effect.Effect<void, HostStepError, MutationReport> = Effect.gen(function* () {
  const report = yield* MutationReport
  const snapshot = yield* report
    .read()
    .pipe(
      Effect.mapError(
        cause => new HostStepError({ detail: `MutationReport error: ${String(cause)}`, key: L3_MUTATION_KEY }),
      ),
    )
  if (snapshot === undefined) {
    return
  }
  const grade = gradeMutationScore(snapshot)
  if (grade === 'auto-fail') {
    return yield* new HostStepError({
      detail: `mutation score ${snapshot.score}% below 60% (age ${snapshot.ageDays}d)`,
      key: L3_MUTATION_KEY,
    })
  }
})
