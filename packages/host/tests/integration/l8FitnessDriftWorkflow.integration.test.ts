/**
 * L8 fitness-drift workflow — end-to-end execution (TODO 17.6).
 *
 * Drives the L8 meta-meta workflow through InMemoryWorkflowRunner against an
 * empty FitnessLedger and asserts the AUTO step passes vacuously (no data
 * → Pearson correlation is null → no drift declared per R9 semantics).
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L8_FITNESS_DRIFT_KEY, l8FitnessDriftAutoStep } from '../../src/application/l8FitnessDriftAutoStep.ts'
import { makeL8CoachImproveCoachWorkflows } from '../../src/domain/l8CoachImproveCoachWorkflows.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { FitnessLedger } from '../../src/ports/driven/FitnessLedger.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL8CoachImproveCoachWorkflows()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const fitnessLedger = yield* FitnessLedger
      const eventStore = yield* EventStore
      return InMemoryHostStepRegistry.layer({
        [L8_FITNESS_DRIFT_KEY]: l8FitnessDriftAutoStep.pipe(
          Effect.provideService(FitnessLedger, fitnessLedger),
          Effect.provideService(EventStore, eventStore),
        ),
      })
    }),
  ).pipe(Layer.provide(fitnessLedgerLayer), Layer.provide(eventStoreLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, fitnessLedgerLayer)
}

describe('L8 fitness-drift workflow', () => {
  it.effect('AUTO step passes vacuously with no fitness data (null Pearson → no drift)', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const wf = makeL8CoachImproveCoachWorkflows()
      const result = yield* runner.run(wf, 'l8-run-001')
      expect(result.status).toBe('completed')
      expect(result.workflowId).toBe(wf.id)
    }).pipe(Effect.provide(makeLayer())),
  )
})
