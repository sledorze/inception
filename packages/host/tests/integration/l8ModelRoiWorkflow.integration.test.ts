/**
 * L8 model-ROI workflow — end-to-end execution (TODO 17.7).
 *
 * Drives the L8 model-ROI workflow through InMemoryWorkflowRunner against an
 * empty EventStore and asserts the AUTO step passes vacuously (no LlmCallCompleted
 * events → empty models array in L8ModelRoiComputed event).
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L8_MODEL_ROI_KEY, l8ModelRoiAutoStep } from '../../src/application/l8ModelRoiAutoStep.ts'
import { makeL8ModelRoiWorkflow } from '../../src/domain/l8ModelRoiWorkflow.ts'
import { EventKind, L8ModelRoiComputedPayload } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { Schema } from 'effect'

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL8ModelRoiWorkflow()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const eventStore = yield* EventStore
      return InMemoryHostStepRegistry.layer({
        [L8_MODEL_ROI_KEY]: l8ModelRoiAutoStep.pipe(Effect.provideService(EventStore, eventStore)),
      })
    }),
  ).pipe(Layer.provide(eventStoreLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, fitnessLedgerLayer)
}

describe('L8 model-ROI workflow', () => {
  it.effect('AUTO step emits L8ModelRoiComputed with empty models when no LlmCallCompleted events exist', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const store = yield* EventStore
      const wf = makeL8ModelRoiWorkflow()
      const result = yield* runner.run(wf, 'l8-roi-run-001')
      expect(result.status).toBe('completed')
      expect(result.workflowId).toBe(wf.id)

      const events = yield* store.query({ kind: [EventKind.L8ModelRoiComputed] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)

      const payload = yield* Schema.decodeUnknownEffect(L8ModelRoiComputedPayload)(events[0]!.payload).pipe(
        Effect.orDie,
      )
      expect(payload.models).toHaveLength(0)
      expect(payload.windowMs).toBe(7 * 24 * 60 * 60 * 1000)
    }).pipe(Effect.provide(makeLayer())),
  )
})
