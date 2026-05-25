/**
 * Protocol contract test for the WorkflowRunner port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 */
import { Effect, Layer, ManagedRuntime, Schema } from 'effect'
import { WorkflowEngine } from 'effect/unstable/workflow'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind, WorkflowStepFailedPayload, WorkflowStepStartedPayload } from '../../src/domain/events.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { WorkflowJudge } from '../../src/domain/workflowJudge.ts'
import { HostStepError } from '../../src/ports/driven/HostStepRegistry.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { FitnessLedger } from '../../src/ports/driven/FitnessLedger.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

const baseWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-run-test',
  name: 'Runner Test Workflow',
  steps: [
    { command: 'echo a', dependsOn: [], id: 'step-a', name: 'Step A', type: 'AUTO' },
    { clues: ['metric-x'], dependsOn: ['step-a'], id: 'step-b', name: 'Step B', type: 'HYBRID' },
    {
      dependsOn: ['step-b'],
      id: 'step-c',
      judgeActor: 'alfred',
      name: 'Step C',
      promptTemplate: 'Assess this',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

type RunnerContext = WorkflowRunner | WorkflowStore | EventStore | FitnessLedger

function runContract(name: string, makeLayer: () => Layer.Layer<RunnerContext>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<RunnerContext, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })

    afterEach(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, RunnerContext>) => rt.runPromise(effect)

    it('run completes and returns a completed WorkflowRun', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          yield* store.save(wf)
          const result = yield* runner.run(wf, 'run-001')
          expect(result.id).toBe('run-001')
          expect(result.status).toBe('completed')
          expect(result.workflowId).toBe(wf.id)
          expect(result.version).toBe(wf.version)
        }),
      )
    })

    it('run emits WorkflowRunStarted and WorkflowRunCompleted events', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-002')
          const events = yield* eventStore.query({})
          const kinds = events.map(e => e.kind)
          expect(kinds).toContain(EventKind.WorkflowRunStarted)
          expect(kinds).toContain(EventKind.WorkflowRunCompleted)
        }),
      )
    })

    it('run emits WorkflowStepStarted + WorkflowStepCompleted for every step', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-003')
          const events = yield* eventStore.query({})
          const starts = events.filter(e => e.kind === EventKind.WorkflowStepStarted)
          const completions = events.filter(e => e.kind === EventKind.WorkflowStepCompleted)
          expect(starts.length).toBe(3)
          expect(completions.length).toBe(3)
        }),
      )
    })

    it('run persists the completed WorkflowRun in WorkflowStore', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          yield* store.save(wf)
          yield* runner.run(wf, 'run-004')
          const runs = yield* store.listRuns(wf.id)
          expect(runs.length).toBe(1)
          expect(runs[0]?.status).toBe('completed')
        }),
      )
    })

    it('run respects topological order: dependencies execute before dependents', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-005')
          const events = yield* eventStore.query({})
          const starts = events.filter(e => e.kind === EventKind.WorkflowStepStarted)
          const stepIds = yield* Effect.forEach(starts, e =>
            Schema.decodeUnknownEffect(WorkflowStepStartedPayload)(e.payload).pipe(
              Effect.map(p => p.stepId),
              Effect.orDie,
            ),
          )
          const aIdx = stepIds.indexOf('step-a')
          const bIdx = stepIds.indexOf('step-b')
          const cIdx = stepIds.indexOf('step-c')
          expect(aIdx).toBeGreaterThanOrEqual(0)
          expect(aIdx).toBeLessThan(bIdx)
          expect(bIdx).toBeLessThan(cIdx)
        }),
      )
    })

    it('run on a workflow with no steps emits only run-level events', async () => {
      const empty: Workflow = { ...baseWorkflow(), id: 'wf-empty', steps: [] }
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(empty)
          const result = yield* runner.run(empty, 'run-006')
          expect(result.status).toBe('completed')
          const events = yield* eventStore.query({})
          const stepStarts = events.filter(e => e.kind === EventKind.WorkflowStepStarted)
          expect(stepStarts.length).toBe(0)
        }),
      )
    })

    it('completed run records a FitnessDatapoint with successRate=1', async () => {
      const wf = baseWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const ledger = yield* FitnessLedger
          yield* store.save(wf)
          yield* runner.run(wf, 'run-007')
          const points = yield* ledger.getDatapoints({ workflowId: wf.id })
          expect(points.length).toBe(1)
          expect(points[0]?.fitness.successRate).toBe(1)
          expect(points[0]?.runId).toBe('run-007')
        }),
      )
    })
  })
}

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

    // P1 Option B: InMemoryWorkflowRunner carries failedStepId directly in the
    // WorkflowRunFailed payload; EffectWorkflowRunner does not (step ID is
    // already in the preceding WorkflowStepFailed event — querying the store
    // from catchCause is fragile).  Both paths are tested explicitly below.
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

// ─── adapter registrations ────────────────────────────────────────────────────

const makeInMemoryLayer = (): Layer.Layer<RunnerContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

const makeEffectLayer = (): Layer.Layer<RunnerContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const fitnessLedgerLayer = InMemoryFitnessLedger.layer
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(WorkflowEngine.layerMemory),
    Layer.provide(fitnessLedgerLayer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer, sandboxLayer, fitnessLedgerLayer)
}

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

runContract('InMemoryWorkflowRunner', makeInMemoryLayer)
runContract('EffectWorkflowRunner', makeEffectLayer)

runFailureContract('InMemoryWorkflowRunner', makeInMemoryFailureLayer)
runFailureContract('EffectWorkflowRunner', makeEffectFailureLayer, { expectFailedStepId: false })

// ─── defect-path contract ─────────────────────────────────────────────────────
// Guards that step defects (Effect.die) — not just typed failures (Effect.fail)
// — produce WorkflowStepFailed + WorkflowRunFailed in both adapters. This was
// previously broken in EffectWorkflowRunner because tapError silently skips defects.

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

    it('step defect returns WorkflowRun with status failed', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          yield* store.save(wf)
          const result = yield* runner.run(wf, 'run-defect-001')
          expect(result.status).toBe('failed')
        }),
      )
    })

    it('step defect emits WorkflowStepFailed event with stepId', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-defect-002')
          const events = yield* eventStore.query({ kind: [EventKind.WorkflowStepFailed] })
          expect(events.length).toBe(1)
          const stepPayload = yield* Schema.decodeUnknownEffect(WorkflowStepFailedPayload)(events[0]?.payload).pipe(
            Effect.orDie,
          )
          expect(stepPayload.stepId).toBe('defect-step')
        }),
      )
    })

    it('step defect emits WorkflowRunFailed event', async () => {
      const wf = defectWorkflow()
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const runner = yield* WorkflowRunner
          const eventStore = yield* EventStore
          yield* store.save(wf)
          yield* runner.run(wf, 'run-defect-003')
          const events = yield* eventStore.query({ kind: [EventKind.WorkflowRunFailed] })
          expect(events.length).toBe(1)
        }),
      )
    })
  })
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

runDefectContract('InMemoryWorkflowRunner', makeInMemoryDefectLayer)
runDefectContract('EffectWorkflowRunner', makeEffectDefectLayer)

// ─── WorkflowJudge default ────────────────────────────────────────────────────

describe('WorkflowJudge default', () => {
  it.effect('noop default returns placeholder verdict', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const verdict = yield* judge.run({
        actor: 'claude',
        correlationId: 'test-correlation' as Parameters<typeof judge.run>[0]['correlationId'],
        prompt: 'Review this.',
      })
      expect(verdict).toBe('[pending agent run]')
    }),
  )
})
