/**
 * Protocol contract — WorkflowRunner failure + defect paths (P85 split from WorkflowRunner.spec.ts).
 * Parametrised over InMemoryWorkflowRunner and EffectWorkflowRunner.
 */
import { Effect, Layer, ManagedRuntime, Schema } from 'effect'
import { WorkflowEngine } from 'effect/unstable/workflow'
import { afterEach, beforeEach, describe, it, expect } from '@effect/vitest'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind, WorkflowStepFailedPayload } from '../../src/domain/events.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { HostStepError } from '../../src/ports/driven/HostStepRegistry.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { FitnessLedger } from '../../src/ports/driven/FitnessLedger.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

type RunnerContext = WorkflowRunner | WorkflowStore | EventStore | FitnessLedger

// ─── failure-path contract ────────────────────────────────────────────────────

const INJECTED_FAIL_KEY = 'host:injected-fail' as const

const failureWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-fail-contract',
  name: 'Failure Contract Workflow',
  steps: [{ command: INJECTED_FAIL_KEY, dependsOn: [], id: 'fail-step', name: 'Fail Step', type: 'AUTO' }],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

function runFailureContract(
  name: string,
  makeLayer: () => Layer.Layer<RunnerContext>,
  opts: { expectFailedStepId?: boolean } = {},
) {
  const { expectFailedStepId = true } = opts
  describe(`${name} — failure path`, () => {
    let rt: ManagedRuntime.ManagedRuntime<RunnerContext, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })

    afterEach(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, RunnerContext>) => rt.runPromise(effect)

    it('AUTO step failure returns WorkflowRun with status failed', async () => {
      const wf = failureWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          yield* store.save(wf)
          const result = yield* runner.run(wf, 'run-fail-001')
          expect(result.status).toBe('failed')
          expect(result.id).toBe('run-fail-001')
        }),
      )
    })

    it('AUTO step failure emits WorkflowStepFailed and WorkflowRunFailed events', async () => {
      const wf = failureWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-fail-002')
          const events = yield* eventStore.query({})
          const kinds = events.map(e => e.kind)
          expect(kinds).toContain(EventKind.WorkflowStepFailed)
          expect(kinds).toContain(EventKind.WorkflowRunFailed)
        }),
      )
    })

    it('AUTO step failure records a FitnessDatapoint with successRate=0', async () => {
      const wf = failureWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const ledger = yield* FitnessLedger
          yield* store.save(wf)
          yield* runner.run(wf, 'run-fail-003')
          const points = yield* ledger.getDatapoints({ workflowId: wf.id })
          expect(points.length).toBe(1)
          expect(points[0]?.fitness.successRate).toBe(0)
          expect(points[0]?.runId).toBe('run-fail-003')
        }),
      )
    })

    if (expectFailedStepId) {
      it('WorkflowRunFailed event carries failedStepId matching the failing step', async () => {
        const wf = failureWorkflow()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const runner = yield* WorkflowRunner
            const eventStore = yield* EventStore
            yield* store.save(wf)
            yield* runner.run(wf, 'run-fail-004')
            const events = yield* eventStore.query({ kind: [EventKind.WorkflowRunFailed] })
            const payload = events[0]?.payload as { failedStepId?: string } | undefined
            expect(payload?.failedStepId).toBe('fail-step')
          }),
        )
      })
    } else {
      it('WorkflowRunFailed event does not carry failedStepId; step ID is in WorkflowStepFailed', async () => {
        const wf = failureWorkflow()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const runner = yield* WorkflowRunner
            const eventStore = yield* EventStore
            yield* store.save(wf)
            yield* runner.run(wf, 'run-fail-004')
            const runFailedEvents = yield* eventStore.query({ kind: [EventKind.WorkflowRunFailed] })
            const runFailedPayload = runFailedEvents[0]?.payload as { failedStepId?: string } | undefined
            expect(runFailedPayload?.failedStepId).toBeUndefined()
            const stepFailedEvents = yield* eventStore.query({ kind: [EventKind.WorkflowStepFailed] })
            const stepPayload = yield* Schema.decodeUnknownEffect(WorkflowStepFailedPayload)(
              stepFailedEvents[0]?.payload,
            ).pipe(Effect.orDie)
            expect(stepPayload.stepId).toBe('fail-step')
          }),
        )
      })
    }
  })
}

// ─── defect-path contract ─────────────────────────────────────────────────────

const INJECTED_DEFECT_KEY = 'host:injected-defect' as const

const defectWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-defect-contract',
  name: 'Defect Contract Workflow',
  steps: [{ command: INJECTED_DEFECT_KEY, dependsOn: [], id: 'defect-step', name: 'Defect Step', type: 'AUTO' }],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

function runDefectContract(name: string, makeLayer: () => Layer.Layer<RunnerContext>) {
  describe(`${name} — defect path`, () => {
    let rt: ManagedRuntime.ManagedRuntime<RunnerContext, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })

    afterEach(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, RunnerContext>) => rt.runPromise(effect)

    it('Effect.die step emits WorkflowStepFailed event', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-defect-001')
          const events = yield* eventStore.query({ kind: [EventKind.WorkflowStepFailed] })
          expect(events.length).toBeGreaterThanOrEqual(1)
        }),
      )
    })

    it('Effect.die step emits WorkflowRunFailed event', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-defect-002')
          const events = yield* eventStore.query({ kind: [EventKind.WorkflowRunFailed] })
          expect(events.length).toBe(1)
        }),
      )
    })

    it('Effect.die step does NOT emit WorkflowStepCompleted event', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-defect-003')
          const events = yield* eventStore.query({ kind: [EventKind.WorkflowStepCompleted] })
          expect(events.length).toBe(0)
        }),
      )
    })
  })
}

// ─── adapter registrations ────────────────────────────────────────────────────

const makeInMemoryFailureLayer = (): Layer.Layer<RunnerContext> => {
  const failingStep = Effect.fail(new HostStepError({ detail: 'injected', key: INJECTED_FAIL_KEY }))
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({ [INJECTED_FAIL_KEY]: failingStep })),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

const makeEffectFailureLayer = (): Layer.Layer<RunnerContext> => {
  const failingStep = Effect.fail(new HostStepError({ detail: 'injected', key: INJECTED_FAIL_KEY }))
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({ [INJECTED_FAIL_KEY]: failingStep })),
    Layer.provide(WorkflowEngine.layerMemory),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

const makeInMemoryDefectLayer = (): Layer.Layer<RunnerContext> => {
  const defectingStep = Effect.die(new Error('injected-defect'))
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({ [INJECTED_DEFECT_KEY]: defectingStep })),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

const makeEffectDefectLayer = (): Layer.Layer<RunnerContext> => {
  const defectingStep = Effect.die(new Error('injected-defect'))
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({ [INJECTED_DEFECT_KEY]: defectingStep })),
    Layer.provide(WorkflowEngine.layerMemory),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

runFailureContract('InMemoryWorkflowRunner', makeInMemoryFailureLayer)
runFailureContract('EffectWorkflowRunner', makeEffectFailureLayer, { expectFailedStepId: false })

runDefectContract('InMemoryWorkflowRunner', makeInMemoryDefectLayer)
runDefectContract('EffectWorkflowRunner', makeEffectDefectLayer)
