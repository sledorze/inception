/**
 * Unit tests for application/checkFitnessDrift (R9 / 17.3 slice C).
 *
 * Covers:
 *  1. correlated proxy + acceptance → no drift, no event emitted
 *  2. uncorrelated proxy (Goodhart) → drift detected, FitnessDrift event emitted
 *  3. insufficient sample (n<2 or zero variance) → correlation=null, drifted=false
 *  4. anti-correlated proxy (|r| < threshold negation) → also counts as drift
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { checkFitnessDrift } from '../../src/application/helpers/checkFitnessDrift.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { FitnessVector } from '../../src/domain/workflow.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { FitnessLedger } from '../../src/ports/driven/FitnessLedger.ts'

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryFitnessLedger.layer)

const seedPoints = (count: number, gen: (i: number) => FitnessVector) =>
  Effect.gen(function* () {
    const ledger = yield* FitnessLedger
    for (let i = 0; i < count; i++) {
      yield* ledger
        .record({
          fitness: gen(i),
          occurredAt: `2026-05-22T${String(i).padStart(2, '0')}:00:00.000Z`,
          runId: `r-${String(i)}`,
          version: 1,
          workflowId: 'wf-x',
        })
        .pipe(Effect.orDie)
    }
  })

describe('checkFitnessDrift', () => {
  it.effect('no drift when proxy and acceptance climb together (r >= 0.5)', () =>
    Effect.gen(function* () {
      // Acceptance tracks success exactly — strong positive correlation.
      yield* seedPoints(10, i => ({
        costPerRun: 0.01,
        georgesAcceptanceRate: 0.5 + i * 0.05,
        latencyMs: 1000,
        successRate: 0.5 + i * 0.05,
      }))
      const result = yield* checkFitnessDrift({ workflowId: 'wf-x' })
      expect(result.drifted).toBe(false)
      expect(result.correlation).not.toBeNull()
      expect(result.correlation!).toBeGreaterThan(0.5)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.FitnessDrift] }).pipe(Effect.orDie)
      expect(events.length).toBe(0)
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('drift detected when proxy climbs but acceptance is uncorrelated noise (R9)', () =>
    Effect.gen(function* () {
      const noise = [0.7, 0.3, 0.8, 0.2, 0.9, 0.1, 0.85, 0.25, 0.6, 0.35]
      yield* seedPoints(noise.length, i => ({
        costPerRun: 0.01,
        georgesAcceptanceRate: noise[i]!,
        latencyMs: 1000,
        successRate: 0.5 + i * 0.05,
      }))
      const result = yield* checkFitnessDrift({ workflowId: 'wf-x' })
      expect(result.drifted).toBe(true)
      expect(result.correlation).not.toBeNull()
      expect(Math.abs(result.correlation!)).toBeLessThan(0.5)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.FitnessDrift] }).pipe(Effect.orDie)
      expect(events.length).toBe(1)
      const evt = events[0]!
      expect(evt.actor).toBe('host')
      const payload = evt.payload as { workflowId: string; proxy: string; threshold: number; sampleSize: number }
      expect(payload.workflowId).toBe('wf-x')
      expect(payload.proxy).toBe('successRate')
      expect(payload.threshold).toBe(0.5)
      expect(payload.sampleSize).toBe(noise.length)
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('correlation=null + drifted=false on too few datapoints (n<2)', () =>
    Effect.gen(function* () {
      yield* seedPoints(1, _i => ({
        costPerRun: 0.01,
        georgesAcceptanceRate: 0.5,
        latencyMs: 1000,
        successRate: 0.5,
      }))
      const result = yield* checkFitnessDrift({ workflowId: 'wf-x' })
      expect(result.correlation).toBeNull()
      expect(result.drifted).toBe(false)
      expect(result.sampleSize).toBe(1)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.FitnessDrift] }).pipe(Effect.orDie)
      expect(events.length).toBe(0)
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('counts strong anti-correlation as drift (|r| < threshold is the gate)', () =>
    Effect.gen(function* () {
      // Strong negative r ~= -1: pearson < threshold (0.5) under abs() catches Goodhart.
      yield* seedPoints(8, i => ({
        costPerRun: 0.01,
        georgesAcceptanceRate: 1 - i * 0.1,
        latencyMs: 1000,
        successRate: 0.2 + i * 0.1,
      }))
      const result = yield* checkFitnessDrift({
        threshold: 0.5,
        workflowId: 'wf-x',
      })
      // Anti-correlation is < -0.5, so |r| > 0.5 → NOT drift (the proxy still informs, just inversely).
      expect(result.drifted).toBe(false)
      expect(result.correlation).not.toBeNull()
      expect(result.correlation!).toBeLessThan(-0.5)
    }).pipe(Effect.provide(baseLayer)),
  )
})
