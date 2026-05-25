/**
 * R9 fitness-proxy drift check (17.3 slice C, §3.5).
 *
 * Reads the last N datapoints for a workflow from the FitnessLedger, computes
 * Pearson correlation between a named proxy dimension and georgesAcceptanceRate,
 * and emits a FitnessDrift event when |r| < threshold.
 *
 * Defaults match the SPEC's R9 entry: window=50, threshold=0.5.
 *
 * Honesty about the threshold: |correlation| < threshold catches both the
 * "uncorrelated" and "anti-correlated" Goodhart cases. SPEC's `correlation < 0.5`
 * literal reading is too permissive (a strongly negative r passes); using the
 * absolute value is the operator-facing intent.
 */
import { DateTime, Effect, Schema } from 'effect'
import { EventKind, FitnessDriftPayload } from '../../domain/events.ts'
import { bootstrapSessionId } from '../../domain/ids.ts'
import { pearsonCorrelation } from '../../domain/pearsonCorrelation.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../domain/tracing.ts'
import type { FitnessVector } from '../../domain/workflow.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { FitnessLedger } from '../../ports/driven/FitnessLedger.ts'

export type FitnessProxyDimension = Exclude<keyof FitnessVector, 'georgesAcceptanceRate'>

export interface CheckFitnessDriftInput {
  readonly workflowId: string
  readonly proxy?: FitnessProxyDimension // default 'successRate'
  readonly windowSize?: number // default 50 (R9)
  readonly threshold?: number // default 0.5 (R9)
}

interface CheckFitnessDriftResult {
  readonly correlation: number | null
  readonly drifted: boolean
  readonly sampleSize: number
}

export const checkFitnessDrift = Effect.fn('Application.checkFitnessDrift')(function* (input: CheckFitnessDriftInput) {
  const proxy: FitnessProxyDimension = input.proxy ?? 'successRate'
  const windowSize = input.windowSize ?? 50
  const threshold = input.threshold ?? 0.5

  const ledger = yield* FitnessLedger
  const points = yield* ledger.getDatapoints({ limit: windowSize, workflowId: input.workflowId }).pipe(Effect.orDie)

  const proxySeries = points.map(p => p.fitness[proxy])
  const acceptanceSeries = points.map(p => p.fitness.georgesAcceptanceRate)
  const correlation = pearsonCorrelation(proxySeries, acceptanceSeries)

  // Cannot decide drift on too few points or zero-variance series. Caller can re-check later.
  if (correlation === null) {
    return { correlation: null, drifted: false, sampleSize: points.length } satisfies CheckFitnessDriftResult
  }

  const drifted = Math.abs(correlation) < threshold
  if (!drifted) {
    return { correlation, drifted: false, sampleSize: points.length } satisfies CheckFitnessDriftResult
  }

  const store = yield* EventStore
  const correlationId = yield* CurrentCorrelationId
  const tenantId = yield* CurrentTenantId
  const payload = { correlation, proxy, sampleSize: points.length, threshold, workflowId: input.workflowId }
  yield* Schema.decodeUnknownEffect(FitnessDriftPayload)(payload).pipe(Effect.orDie)
  yield* store
    .append({
      actor: 'host',
      correlationId,
      kind: EventKind.FitnessDrift,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload,
      schemaV: 1,
      sessionId: bootstrapSessionId,
      storyRef: 'S17',
      tenantId,
    })
    .pipe(Effect.orDie)

  return { correlation, drifted: true, sampleSize: points.length } satisfies CheckFitnessDriftResult
})
