/**
 * InMemoryFitnessLedger — Ref<Map<workflowId, FitnessDatapoint[]>>.
 *
 * Datapoints are appended in insertion order. `getDatapoints` filters by
 * `sinceIso` (ISO lex-compare is sufficient — all timestamps are normalised)
 * and trims by `limit` keeping the newest entries.
 *
 * `getAggregate` returns means over the filtered window; on an empty window
 * all means are 0 (consumers should branch on count === 0).
 */
import { Effect, Layer, Ref } from 'effect'
import type { FitnessAggregate, FitnessDatapoint, FitnessQuery } from '../../ports/driven/FitnessLedger.ts'
import { FitnessLedger } from '../../ports/driven/FitnessLedger.ts'

const emptyAggregate: FitnessAggregate = {
  count: 0,
  meanCostPerRun: 0,
  meanGeorgesAcceptanceRate: 0,
  meanLatencyMs: 0,
  meanSuccessRate: 0,
}

const aggregate = (points: readonly FitnessDatapoint[]): FitnessAggregate => {
  if (points.length === 0) {
    return emptyAggregate
  }
  const sums = points.reduce(
    (acc, p) => ({
      accept: acc.accept + p.fitness.georgesAcceptanceRate,
      cost: acc.cost + p.fitness.costPerRun,
      latency: acc.latency + p.fitness.latencyMs,
      success: acc.success + p.fitness.successRate,
    }),
    { accept: 0, cost: 0, latency: 0, success: 0 },
  )
  const n = points.length
  return {
    count: n,
    meanCostPerRun: sums.cost / n,
    meanGeorgesAcceptanceRate: sums.accept / n,
    meanLatencyMs: sums.latency / n,
    meanSuccessRate: sums.success / n,
  }
}

const filterPoints = (points: readonly FitnessDatapoint[], q: FitnessQuery): readonly FitnessDatapoint[] => {
  const filtered = q.sinceIso !== undefined ? points.filter(p => p.occurredAt >= q.sinceIso!) : points
  if (q.limit !== undefined && filtered.length > q.limit) {
    return filtered.slice(filtered.length - q.limit)
  }
  return filtered
}

export const InMemoryFitnessLedger = {
  layer: Layer.effect(
    FitnessLedger,
    Effect.gen(function* () {
      const store = yield* Ref.make(new Map<string, FitnessDatapoint[]>())

      return FitnessLedger.of({
        getAggregate: (q: FitnessQuery) =>
          Ref.get(store).pipe(Effect.map(m => aggregate(filterPoints(m.get(q.workflowId) ?? [], q)))),

        getDatapoints: (q: FitnessQuery) =>
          Ref.get(store).pipe(Effect.map(m => filterPoints(m.get(q.workflowId) ?? [], q))),

        record: (datapoint: FitnessDatapoint) =>
          Ref.update(store, m => {
            const existing = m.get(datapoint.workflowId) ?? []
            const next = new Map(m)
            next.set(datapoint.workflowId, [...existing, datapoint])
            return next
          }),
      })
    }),
  ),
}
