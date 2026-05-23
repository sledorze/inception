/**
 * Production `MutationReport` adapter — reads Stryker's JSON report from
 * the filesystem (host trust domain; NOT sandboxed; mirrors `NodeGitLog`).
 *
 * The L3 AUTO step needs:
 *   - The aggregate mutation score (parsed from `reports/mutation/mutation.json`)
 *   - The artifact's age in days (from the file's mtime — stale reports
 *     downgrade to `hybrid-stale`)
 *
 * Absent file → `undefined` (caller maps to `hybrid-low`). Unreadable /
 * malformed file → typed `MutationReportError` so the AUTO step can
 * surface a precise reason rather than dying on a parse Defect.
 */
import { Clock, Effect, FileSystem, Layer, Option } from 'effect'
import { computeMutationScore, type StrykerReport } from '../../domain/mutationGrade.ts'
import { MutationReport, MutationReportError, type MutationReportSnapshot } from '../../ports/driven/MutationReport.ts'

const MS_PER_DAY = 86_400_000

const parseReport = (raw: string): StrykerReport => {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('mutation report root must be an object')
  }
  return parsed as StrykerReport
}

export const FileMutationReport = {
  layer: (reportPath: string) =>
    Layer.effect(
      MutationReport,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        return MutationReport.of({
          read: () =>
            Effect.gen(function* () {
              const exists = yield* fs
                .exists(reportPath)
                .pipe(Effect.mapError(cause => new MutationReportError({ detail: `exists: ${String(cause)}` })))
              if (!exists) {
                return undefined
              }
              const raw = yield* fs
                .readFileString(reportPath)
                .pipe(Effect.mapError(cause => new MutationReportError({ detail: `read: ${String(cause)}` })))
              const stat = yield* fs
                .stat(reportPath)
                .pipe(Effect.mapError(cause => new MutationReportError({ detail: `stat: ${String(cause)}` })))
              const nowMs = yield* Clock.currentTimeMillis
              const report = yield* Effect.try({
                catch: cause => new MutationReportError({ detail: `parse: ${String(cause)}` }),
                try: () => parseReport(raw),
              })
              const score = computeMutationScore(report)
              // Treat missing mtime as maximally stale — forces a `hybrid-stale`
              // grade rather than silently passing as `ageDays = 0`. Platforms /
              // mounts without mtime support would otherwise mask staleness.
              const ageDays = Option.match(stat.mtime, {
                onNone: () => Number.POSITIVE_INFINITY,
                onSome: d => Math.max(0, Math.floor((nowMs - d.getTime()) / MS_PER_DAY)),
              })
              const snapshot: MutationReportSnapshot = { ageDays, score }
              return snapshot
            }),
        })
      }),
    ),
}
