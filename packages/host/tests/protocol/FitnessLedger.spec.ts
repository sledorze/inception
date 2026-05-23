/**
 * Protocol contract for FitnessLedger (17.3 / §2.13 / L2.14).
 * Parametrised over every bound adapter; Liskov substitution proven by test, not intent.
 *
 * Currently bound: InMemoryFitnessLedger. When a persistent adapter lands (Sqlite/Postgres),
 * add it to the runContract block — the contract MUST pass against every adapter.
 */
import type { Layer } from 'effect'
import { Effect, ManagedRuntime } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { FitnessLedger } from '../../src/ports/driven/FitnessLedger.ts'
import type { FitnessDatapoint } from '../../src/ports/driven/FitnessLedger.ts'

const dp = (overrides: Partial<FitnessDatapoint> = {}): FitnessDatapoint => ({
  fitness: { costPerRun: 0.01, georgesAcceptanceRate: 0.7, latencyMs: 1200, successRate: 0.9 },
  occurredAt: '2026-05-22T12:00:00.000Z',
  runId: 'run-1',
  version: 1,
  workflowId: 'wf-a',
  ...overrides,
})

function runContract(name: string, makeLayer: () => Layer.Layer<FitnessLedger>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<FitnessLedger, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })
    afterEach(() => rt.dispose())

    const run = <A>(e: Effect.Effect<A, unknown, FitnessLedger>) => rt.runPromise(e)

    it('record + getDatapoints round-trips a single datapoint', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          yield* ledger.record(dp())
          return yield* ledger.getDatapoints({ workflowId: 'wf-a' })
        }),
      )
      expect(result).toHaveLength(1)
      expect(result[0]?.runId).toBe('run-1')
    })

    it('getDatapoints returns empty array for an unknown workflowId', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          yield* ledger.record(dp({ workflowId: 'wf-a' }))
          return yield* ledger.getDatapoints({ workflowId: 'wf-other' })
        }),
      )
      expect(result).toEqual([])
    })

    it('getDatapoints filters by sinceIso (lexicographic on ISO-8601)', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          yield* ledger.record(dp({ occurredAt: '2026-05-22T10:00:00.000Z', runId: 'r-old' }))
          yield* ledger.record(dp({ occurredAt: '2026-05-22T14:00:00.000Z', runId: 'r-new' }))
          return yield* ledger.getDatapoints({ sinceIso: '2026-05-22T12:00:00.000Z', workflowId: 'wf-a' })
        }),
      )
      expect(result.map(p => p.runId)).toEqual(['r-new'])
    })

    it('getDatapoints with limit keeps the newest N (insertion-order tail)', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          for (let i = 0; i < 5; i++) {
            yield* ledger.record(dp({ occurredAt: `2026-05-22T1${String(i)}:00:00.000Z`, runId: `r-${String(i)}` }))
          }
          return yield* ledger.getDatapoints({ limit: 2, workflowId: 'wf-a' })
        }),
      )
      expect(result.map(p => p.runId)).toEqual(['r-3', 'r-4'])
    })

    it('getAggregate returns means over the matching window', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          yield* ledger.record(
            dp({
              fitness: { costPerRun: 0.01, georgesAcceptanceRate: 0.5, latencyMs: 1000, successRate: 0.8 },
              runId: 'r-1',
            }),
          )
          yield* ledger.record(
            dp({
              fitness: { costPerRun: 0.03, georgesAcceptanceRate: 0.9, latencyMs: 2000, successRate: 1.0 },
              runId: 'r-2',
            }),
          )
          return yield* ledger.getAggregate({ workflowId: 'wf-a' })
        }),
      )
      expect(result.count).toBe(2)
      expect(result.meanCostPerRun).toBeCloseTo(0.02, 6)
      expect(result.meanGeorgesAcceptanceRate).toBeCloseTo(0.7, 6)
      expect(result.meanLatencyMs).toBeCloseTo(1500, 6)
      expect(result.meanSuccessRate).toBeCloseTo(0.9, 6)
    })

    it('getAggregate on empty window returns count=0 with zeroed means', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          return yield* ledger.getAggregate({ workflowId: 'never-seen' })
        }),
      )
      expect(result.count).toBe(0)
      expect(result.meanSuccessRate).toBe(0)
      expect(result.meanGeorgesAcceptanceRate).toBe(0)
    })

    it('datapoints from different workflowIds are isolated', async () => {
      const result = await run(
        Effect.gen(function* () {
          const ledger = yield* FitnessLedger
          yield* ledger.record(dp({ runId: 'a-1', workflowId: 'wf-a' }))
          yield* ledger.record(dp({ runId: 'b-1', workflowId: 'wf-b' }))
          const a = yield* ledger.getDatapoints({ workflowId: 'wf-a' })
          const b = yield* ledger.getDatapoints({ workflowId: 'wf-b' })
          return { a: a.map(p => p.runId), b: b.map(p => p.runId) }
        }),
      )
      expect(result.a).toEqual(['a-1'])
      expect(result.b).toEqual(['b-1'])
    })
  })
}

runContract('InMemoryFitnessLedger', () => InMemoryFitnessLedger.layer)
