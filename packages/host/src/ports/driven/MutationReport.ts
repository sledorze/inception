/**
 * Read-only access to the Stryker mutation-test report from the host trust
 * domain.
 *
 * Introduced to unblock the L3 meta-loop migration (TODO 17.5). The shell
 * script `scripts/loop-health.sh` reads `reports/mutation/mutation.json` +
 * its mtime for the L3 Assessment-Frame loop; that check has to migrate
 * behind a typed port (L1.3 code-over-data, L2.14 hex boundaries) before
 * the script can be retired.
 *
 * Narrow API by design: only the L3 AUTO step's needs — mutation score
 * (integer percent) and artifact age in days. Expand on real demand.
 *
 * Mirrors the `GitLog` port shape (used by L2 recency).
 */
import type { Effect } from 'effect'
import { Context, Schema } from 'effect'

export type MutationReportSnapshot = {
  /** Aggregate mutation score 0..100, or -1 when the report has no testable mutants. */
  readonly score: number
  /**
   * Whole days since the report file's mtime, or `Number.POSITIVE_INFINITY`
   * when mtime is unreported (forces `hybrid-stale` rather than silently
   * passing as `ageDays = 0`).
   */
  readonly ageDays: number
}

export const MutationReportErrorTag = '@app/host/MutationReportError' as const
export class MutationReportError extends Schema.TaggedErrorClass<MutationReportError>()(MutationReportErrorTag, {
  detail: Schema.String,
}) {}

export class MutationReport extends Context.Service<
  MutationReport,
  {
    /**
     * Returns `undefined` when the report file is absent (callers map this
     * to a HYBRID-red signal — missing artifact ≠ failing mutants).
     */
    readonly read: () => Effect.Effect<MutationReportSnapshot | undefined, MutationReportError>
  }
>()('@app/host/ports/driven/MutationReport') {}
