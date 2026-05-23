/**
 * In-memory `MutationReport` adapter for tests.
 *
 * Wraps a static `MutationReportSnapshot | undefined` (or an error to throw)
 * into the port shape. Tests use this to drive the L3 AUTO step through its
 * pass / hybrid-low / hybrid-stale / auto-fail branches without touching
 * the filesystem.
 */
import { Effect, Layer } from 'effect'
import { MutationReport, MutationReportError, type MutationReportSnapshot } from '../../ports/driven/MutationReport.ts'

export const InMemoryMutationReport = {
  layer: (snapshot: MutationReportSnapshot | undefined) =>
    Layer.effect(
      MutationReport,
      Effect.succeed(
        MutationReport.of({
          read: () => Effect.succeed(snapshot),
        }),
      ),
    ),
  layerFailing: (detail: string) =>
    Layer.effect(
      MutationReport,
      Effect.succeed(
        MutationReport.of({
          read: () => Effect.fail(new MutationReportError({ detail })),
        }),
      ),
    ),
}
