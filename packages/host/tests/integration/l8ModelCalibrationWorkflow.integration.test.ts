/**
 * L8 model-calibration workflow — end-to-end execution (TODO 17.7).
 *
 * Drives the L8 model-calibration workflow through InMemoryWorkflowRunner.
 * Uses an in-memory fake LanguageModel to verify:
 *   1. When callCount < MIN_SAMPLES, the step runs calibration probes.
 *   2. The step emits L8ModelCalibrationRan with needsProbing populated.
 *   3. The probe call count equals MIN_SAMPLES (3).
 */
import { ConfigProvider, Effect, Layer, Ref, Schema } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import {
  L8_MODEL_CALIBRATION_KEY,
  l8ModelCalibrationAutoStep,
} from '../../src/application/l8ModelCalibrationAutoStep.ts'
import { makeL8ModelCalibrationWorkflow } from '../../src/domain/l8ModelCalibrationWorkflow.ts'
import { llmCalibrationSuite } from '../../src/domain/llmCalibrationSuite.ts'
import { EventKind, L8ModelCalibrationRanPayload } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'

const TEST_MODEL = 'test-model'
const MIN_SAMPLES = 3

const makeLayer = (callCountRef: Ref.Ref<number>) => {
  // Fake LanguageModel that increments callCountRef on each generateText call.
  const fakeLmLayer = Layer.succeed(
    LanguageModel.LanguageModel,
    LanguageModel.LanguageModel.of({
      generateObject: (() => Effect.die('not used')) as LanguageModel.Service['generateObject'],
      generateText: () =>
        Ref.update(callCountRef, n => n + 1).pipe(
          Effect.as(new LanguageModel.GenerateTextResponse([{ text: 'ready', type: 'text' }])),
        ) as ReturnType<LanguageModel.Service['generateText']>,
      streamObject: (() => Effect.die('not used')) as LanguageModel.Service['streamObject'],
      streamText: (() => Effect.die('not used')) as LanguageModel.Service['streamText'],
    }),
  )

  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL8ModelCalibrationWorkflow()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const eventStore = yield* EventStore
      const languageModel = yield* LanguageModel.LanguageModel
      return InMemoryHostStepRegistry.layer({
        [L8_MODEL_CALIBRATION_KEY]: l8ModelCalibrationAutoStep.pipe(
          Effect.provideService(LanguageModel.LanguageModel, languageModel),
          Effect.provideService(EventStore, eventStore),
        ),
      })
    }),
  ).pipe(Layer.provide(eventStoreLayer), Layer.provide(fakeLmLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, fitnessLedgerLayer)
}

describe('L8 model-calibration workflow', () => {
  it.effect('AUTO step emits L8ModelCalibrationRan with needsProbing when below MIN_SAMPLES', () => {
    const callCountRef = Ref.makeUnsafe(0)
    return Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const store = yield* EventStore
      const wf = makeL8ModelCalibrationWorkflow()
      const result = yield* runner.run(wf, 'l8-cal-run-001')
      expect(result.status).toBe('completed')
      expect(result.workflowId).toBe(wf.id)

      const events = yield* store.query({ kind: [EventKind.L8ModelCalibrationRan] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)

      const payload = yield* Schema.decodeUnknownEffect(L8ModelCalibrationRanPayload)(events[0]!.payload).pipe(
        Effect.orDie,
      )
      expect(payload.needsProbing).toContain(TEST_MODEL)
      expect(payload.models).toHaveLength(1)
      expect(payload.models[0]!.model).toBe(TEST_MODEL)
      expect(payload.models[0]!.callCount).toBe(0)

      // Confirm the probe ran exactly MIN_SAMPLES times.
      expect(yield* Ref.get(callCountRef)).toBe(MIN_SAMPLES)

      // Verify the suite is non-empty (confirms llmCalibrationSuite import is exercised).
      expect(llmCalibrationSuite.length).toBeGreaterThan(0)
    }).pipe(
      Effect.provide(makeLayer(callCountRef)),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ LLM_MODEL: TEST_MODEL })),
    )
  })
})
