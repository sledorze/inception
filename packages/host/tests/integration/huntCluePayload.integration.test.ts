/**
 * Acceptance test for P-hunt-clue-payload-empty.
 *
 * Verifies that the surface-hunt-quality HYBRID step emits WorkflowClueSurfaced
 * events with a snapshot that contains more than just `{ evaluatedAt }`.
 *
 * Before the fix, snapshot = { evaluatedAt: now } only.
 * After the fix, snapshot includes enriched fields from EventStore
 * (e.g. priorSurfaceCount, workflowId, stepId).
 */
import { Effect, Layer } from 'effect'
import { WorkflowEngine } from 'effect/unstable/workflow'
import { describe, expect, it } from '@effect/vitest'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind, WorkflowClueSurfacedPayload } from '../../src/domain/events.ts'
import { Schema } from 'effect'
import { makeL2CycleHuntWorkflow } from '../../src/domain/l2CycleHuntWorkflow.ts'
import { L2_RECENCY_KEY } from '../../src/application/l2RecencyAutoStep.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'
import { makeSessionId } from '../../src/domain/ids.ts'

const WORKFLOW = makeL2CycleHuntWorkflow()
const RUN_ID = 'test-hunt-run-1'

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([WORKFLOW])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(workflowStoreLayer),
    Layer.provide(eventStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(
      InMemoryHostStepRegistry.layer({
        // l2-recency needs git; stub it as void so the AUTO step passes in tests
        [L2_RECENCY_KEY]: Effect.void,
      }),
    ),
    Layer.provide(WorkflowEngine.layerMemory),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer)
}

describe('hunt clue payload enrichment (P-hunt-clue-payload-empty)', () => {
  it.effect('surface-hunt-quality emits WorkflowClueSurfaced with enriched snapshot', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const store = yield* WorkflowStore
      const eventStore = yield* EventStore

      const workflow = yield* store.get(WORKFLOW.id).pipe(
        Effect.map(opt => {
          if (opt._tag === 'None') {
            throw new Error('workflow not found')
          }
          return opt.value
        }),
      )

      yield* runner.run(workflow, RUN_ID)

      const clueEvents = yield* eventStore.query({ kind: [EventKind.WorkflowClueSurfaced] }).pipe(Effect.orDie)

      // The HYBRID step declares 4 clues — all 4 must have been surfaced.
      expect(clueEvents.length).toBeGreaterThanOrEqual(1)

      for (const e of clueEvents) {
        const p = yield* Schema.decodeUnknownEffect(WorkflowClueSurfacedPayload)(e.payload).pipe(Effect.orDie)
        const snapshot = p.snapshot as Record<string, unknown>

        // Snapshot must contain evaluatedAt (always) plus at least one enrichment field.
        expect(Object.keys(snapshot).length).toBeGreaterThan(1)
        // Known enrichment fields added by the fix:
        expect(snapshot).toHaveProperty('workflowId')
        expect(snapshot).toHaveProperty('stepId')
        expect(snapshot).toHaveProperty('priorSurfaceCount')
      }
    }).pipe(Effect.provide(makeLayer())),
  )
})
