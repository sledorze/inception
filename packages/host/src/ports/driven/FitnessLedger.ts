/**
 * FitnessLedger driven port (17.3 / §4.5).
 *
 * Append-only datapoint store keyed by workflowId. Each datapoint is a single
 * run's measured FitnessVector (successRate, georgesAcceptanceRate, latencyMs,
 * costPerRun) plus the workflow version that produced it.
 *
 * Why a separate port (not EventStore)?
 *   - The EventStore is general-purpose and unindexed; fitness analysis runs
 *     hot (rolling means, Pearson correlation) and wants O(1) per-workflow
 *     lookup, not O(N) scan.
 *   - Datapoints are append-only metrics, not domain events. Mixing them into
 *     the trace dilutes the storyRef contract (L2.5).
 *
 * Consumers:
 *   - WorkflowRunner.run() records on completion (next slice).
 *   - R9 drift check reads `getDatapoints(...)` and runs Pearson on
 *     (proxy fitness, georgesAcceptanceRate). Slice C.
 *   - Backoffice surfaces rolling metrics per workflow.
 */
import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import { FitnessVector } from '../../domain/workflow.ts'

export const FitnessLedgerErrorTag = '@app/host/FitnessLedgerError' as const
export class FitnessLedgerError extends Schema.TaggedErrorClass<FitnessLedgerError>()(FitnessLedgerErrorTag, {
  cause: Schema.Defect,
}) {}

export const FitnessDatapoint = Schema.Struct({
  fitness: FitnessVector,
  occurredAt: Schema.String, // ISO-8601
  runId: Schema.String,
  version: Schema.Number,
  workflowId: Schema.String,
})
export type FitnessDatapoint = typeof FitnessDatapoint.Type

export interface FitnessQuery {
  readonly workflowId: string
  // ISO-8601 lower bound (inclusive); omit for full history.
  readonly sinceIso?: string
  // Caps the result size; the newest N datapoints are returned.
  readonly limit?: number
}

export interface FitnessAggregate {
  readonly count: number
  readonly meanCostPerRun: number
  readonly meanGeorgesAcceptanceRate: number
  readonly meanLatencyMs: number
  readonly meanSuccessRate: number
}

export class FitnessLedger extends Context.Service<
  FitnessLedger,
  {
    readonly record: (datapoint: FitnessDatapoint) => Effect.Effect<void, FitnessLedgerError>
    readonly getDatapoints: (q: FitnessQuery) => Effect.Effect<readonly FitnessDatapoint[], FitnessLedgerError>
    readonly getAggregate: (q: FitnessQuery) => Effect.Effect<FitnessAggregate, FitnessLedgerError>
  }
>()('@app/host/ports/driven/FitnessLedger') {}
