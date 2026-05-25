/**
 * L3 Assessment-Frame workflow — end-to-end execution (TODO 17.5).
 *
 * Drives the seed L3 workflow through `InMemoryWorkflowRunner` against a
 * fixture `MutationReport` and asserts the AUTO step dispatches through
 * the `HostStepRegistry`:
 *
 *  - Healthy report (score 90 %, age 1 d) → AUTO passes; `WorkflowRunStarted`
 *    and `WorkflowStepCompleted` for the AUTO step are emitted.
 *  - Failing report (score 30 %)         → AUTO step fails with `HostStepError`;
 *    WorkflowStepFailed + WorkflowRunFailed are emitted (guard fires).
 *  - Missing report                      → AUTO no-ops (HYBRID semantics
 *    inherited from `loop-health.sh`); workflow proceeds without failing.
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryMutationReport } from '../../src/adapters/driven/InMemoryMutationReport.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L3_MUTATION_KEY, l3MutationAutoStep } from '../../src/application/l3MutationAutoStep.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { makeL3AssessmentWorkflow } from '../../src/domain/l3AssessmentWorkflow.ts'
import { CurrentCorrelationId } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { MutationReport, type MutationReportSnapshot } from '../../src/ports/driven/MutationReport.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'

const makeLayer = (snapshot: MutationReportSnapshot | undefined) => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL3AssessmentWorkflow()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const mutationReportLayer = InMemoryMutationReport.layer(snapshot)
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const report = yield* MutationReport
      return InMemoryHostStepRegistry.layer({
        [L3_MUTATION_KEY]: l3MutationAutoStep.pipe(Effect.provideService(MutationReport, report)),
      })
    }),
  ).pipe(Layer.provide(mutationReportLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, mutationReportLayer)
}

describe('L3 Assessment-Frame workflow — end-to-end via host-step registry', () => {
  it.effect('healthy report (score 90 %, age 1 d) → AUTO succeeds, WorkflowStepCompleted emitted', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL3AssessmentWorkflow(), 'l3-run-healthy')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowRunStarted)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(Effect.provide(makeLayer({ ageDays: 1, score: 90 }))),
  )

  it.effect('failing report (score 30 %) → AUTO step fails (guard fires)', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      const run = yield* runner
        .run(makeL3AssessmentWorkflow(), 'l3-run-failing')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      // Runner now returns a failed WorkflowRun instead of dying.
      expect(run.status).toBe('failed')
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepFailed)
      expect(kinds).toContain(EventKind.WorkflowRunFailed)
    }).pipe(Effect.provide(makeLayer({ ageDays: 0, score: 30 }))),
  )

  it.effect('absent report → AUTO no-ops, workflow proceeds', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL3AssessmentWorkflow(), 'l3-run-absent')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(Effect.provide(makeLayer(undefined))),
  )

  it.effect('hybrid-low report (score 65 %) → AUTO completes without HostStepError', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL3AssessmentWorkflow(), 'l3-run-hybrid-low')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(Effect.provide(makeLayer({ ageDays: 0, score: 65 }))),
  )

  it.effect('hybrid-stale report (score 90 %, age 30 d) → AUTO completes without HostStepError', () =>
    Effect.gen(function* () {
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL3AssessmentWorkflow(), 'l3-run-hybrid-stale')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(Effect.provide(makeLayer({ ageDays: 30, score: 90 }))),
  )
})
