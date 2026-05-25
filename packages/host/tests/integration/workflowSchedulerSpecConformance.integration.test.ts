/**
 * Conformance: runtime → Lean workflow-scheduler spec (17.4).
 *
 * Couples `formal/lean/WorkflowScheduler.lean` to the production adapter so
 * the spec stops being paper safety (AL.5). Tests:
 *
 *  1. Positive (InMemoryWorkflowRunner + EffectWorkflowRunner): drive a real DAG
 *     workflow, harvest emitted scheduler events, feed through `checkTrace` — zero
 *     violations expected (Liskov: both adapters satisfy the same spec).
 *  2. Failure path (InMemoryWorkflowRunner): step fails → WorkflowStepFailed +
 *     WorkflowRunFailed emitted; trace still spec-conformant.
 *  3. Watch-the-guard-fire: a synthetic out-of-order trace must produce violations,
 *     proving the checker is not vacuously green.
 *
 * Adding a new transition to the runner (e.g. WorkflowRunCancelled) without
 * also updating `domain/workflowSchedulerSpec/` + the Lean file will fail this test.
 */
import { Effect, Layer, ManagedRuntime } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { layerMemory as workflowEngineLayerMemory } from 'effect/unstable/workflow/WorkflowEngine'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { CurrentCorrelationId } from '../../src/domain/tracing.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import {
  checkTrace,
  isWorkflowSchedulerEvent,
  type RelevantEvent,
  type RelevantPayload,
} from '../../src/domain/workflowSchedulerSpec/index.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

// ─── fixtures ─────────────────────────────────────────────────────────────────

const dagWorkflow = (): Workflow => ({
  authoredBy: 'alfred',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-spec-dag',
  name: 'Spec DAG fixture',
  steps: [
    { command: 'echo s1', dependsOn: [], id: 's1', name: 'Step 1', type: 'AUTO' },
    { command: 'echo s2', dependsOn: ['s1'], id: 's2', name: 'Step 2', type: 'AUTO' },
    { command: 'echo s3', dependsOn: ['s2'], id: 's3', name: 'Step 3', type: 'AUTO' },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

const harvestSchedulerEvents = (runId: string) =>
  Effect.gen(function* () {
    const eventStore = yield* EventStore
    const events = yield* eventStore.query({}).pipe(Effect.orDie)
    return events
      .filter(e => isWorkflowSchedulerEvent(e.kind))
      .filter(e => (e.payload as { runId?: string }).runId === runId)
      .map((e): RelevantEvent => ({ kind: e.kind, payload: e.payload as RelevantPayload }))
  })

// ─── shared layer builders ────────────────────────────────────────────────────

type TestContext = EventStore | WorkflowStore | WorkflowRunner

const makeInMemoryLayer = (exitCode = 0): Layer.Layer<TestContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode, stderrHash: '', stdoutHash: '' })
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer)
}

const makeEffectRunnerLayer = (): Layer.Layer<TestContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const engineLayer = workflowEngineLayerMemory
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(engineLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer)
}

const makeEffectFailureLayer = (): Layer.Layer<TestContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 1, stderrHash: '', stdoutHash: '' })
  const engineLayer = workflowEngineLayerMemory
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(engineLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer)
}

// ─── helpers ──────────────────────────────────────────────────────────────────

const runDagWorkflow = (runId: string) =>
  Effect.gen(function* () {
    const wfStore = yield* WorkflowStore
    const runner = yield* WorkflowRunner
    const workflow = dagWorkflow()
    yield* wfStore.save(workflow)
    const run = yield* runner
      .run(workflow, runId)
      .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
    // Positive conformance: the run must complete, not merely emit the right events.
    expect(run.status).toBe('completed')
    return workflow
  })

// ─── parametrised happy-path conformance ─────────────────────────────────────

function runHappyPathConformance(name: string, makeLayer: () => Layer.Layer<TestContext>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<TestContext, never>
    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })
    afterEach(() => rt.dispose())

    it('emits a spec-conformant trace for a successful DAG run', async () => {
      await rt.runPromise(
        Effect.gen(function* () {
          const workflow = yield* runDagWorkflow('run-1')
          const trace = yield* harvestSchedulerEvents('run-1')
          // RunStarted + 3×(StepStarted + StepCompleted) + RunCompleted = 8 events
          expect(trace.length).toBe(8)
          const violations = checkTrace(workflow, trace)
          expect(violations).toEqual([])
        }),
      )
    })
  })
}

runHappyPathConformance('InMemoryWorkflowRunner — happy path', makeInMemoryLayer)
runHappyPathConformance('EffectWorkflowRunner — happy path', makeEffectRunnerLayer)

// ─── failure path (InMemoryWorkflowRunner) ────────────────────────────────────

describe('InMemoryWorkflowRunner — step-failure path', () => {
  let rt: ManagedRuntime.ManagedRuntime<TestContext, never>
  beforeEach(() => {
    rt = ManagedRuntime.make(makeInMemoryLayer(1))
  }) // exitCode 1 → step fails
  afterEach(() => rt.dispose())

  it('emits WorkflowStepFailed + WorkflowRunFailed and the trace is spec-conformant', async () => {
    await rt.runPromise(
      Effect.gen(function* () {
        // runDagWorkflow asserts status=completed; inline here to accept status=failed.
        const wfStore = yield* WorkflowStore
        const runner = yield* WorkflowRunner
        const workflow = dagWorkflow()
        yield* wfStore.save(workflow)
        const run = yield* runner
          .run(workflow, 'run-fail-1')
          .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
        expect(run.status).toBe('failed')

        const trace = yield* harvestSchedulerEvents('run-fail-1')
        // RunStarted + StepStarted + StepFailed + RunFailed = 4 events (first step fails)
        expect(trace.length).toBe(4)
        expect(trace.some(e => e.kind === EventKind.WorkflowStepFailed)).toBe(true)
        expect(trace.some(e => e.kind === EventKind.WorkflowRunFailed)).toBe(true)
        const violations = checkTrace(workflow, trace)
        expect(violations).toEqual([])
      }),
    )
  })
})

// ─── failure path (EffectWorkflowRunner) — spec-conformance via checkTrace ────

describe('EffectWorkflowRunner — step-failure path', () => {
  let rt: ManagedRuntime.ManagedRuntime<TestContext, never>
  beforeEach(() => {
    rt = ManagedRuntime.make(makeEffectFailureLayer())
  })
  afterEach(() => rt.dispose())

  it('emits WorkflowStepFailed + WorkflowRunFailed and the trace is spec-conformant', async () => {
    await rt.runPromise(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const runner = yield* WorkflowRunner
        const workflow = dagWorkflow()
        yield* wfStore.save(workflow)
        const run = yield* runner
          .run(workflow, 'run-eff-fail-1')
          .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
        expect(run.status).toBe('failed')

        const trace = yield* harvestSchedulerEvents('run-eff-fail-1')
        expect(trace.some(e => e.kind === EventKind.WorkflowStepFailed)).toBe(true)
        expect(trace.some(e => e.kind === EventKind.WorkflowRunFailed)).toBe(true)
        // checkTrace proves ordering/cardinality — WorkflowRunFailed must appear
        // only after WorkflowStepFailed and with no step still running.
        const violations = checkTrace(workflow, trace)
        expect(violations).toEqual([])
      }),
    )
  })
})

// ─── watch-the-guard-fire (synthetic bad trace) ───────────────────────────────

describe('workflow-scheduler spec — guard fires on bad trace', () => {
  it('reports violations when the trace contradicts the spec', () => {
    const workflow = dagWorkflow()
    const badTrace = [
      // s2 started before s1 completed → DependencyRespected violation
      { kind: EventKind.WorkflowRunStarted, payload: { runId: 'r', workflowId: workflow.id } },
      { kind: EventKind.WorkflowStepStarted, payload: { runId: 'r', stepId: 's2', workflowId: workflow.id } },
      // RunCompleted while s2 still running → CompletedRunHasAllStepsCompleted violation
      { kind: EventKind.WorkflowRunCompleted, payload: { runId: 'r', workflowId: workflow.id } },
    ]
    const violations = checkTrace(workflow, badTrace)
    expect(violations.length).toBeGreaterThanOrEqual(2)
    expect(violations[0]?.reason).toMatch(/dependsOn/u)
    expect(violations[1]?.reason).toMatch(/every step to be completed/u)
  })

  it('accepts a valid WorkflowRunCancelled trace (run started → cancelled, no active steps)', () => {
    const workflow = dagWorkflow()
    const validCancelTrace = [
      { kind: EventKind.WorkflowRunStarted, payload: { runId: 'r', workflowId: workflow.id } },
      { kind: EventKind.WorkflowRunCancelled, payload: { runId: 'r', workflowId: workflow.id } },
    ]
    const violations = checkTrace(workflow, validCancelTrace)
    expect(violations).toEqual([])
  })

  it('reports a violation for WorkflowRunCancelled when not in running state', () => {
    const workflow = dagWorkflow()
    // Cancellation from idle (no RunStarted) must be rejected
    const badTrace = [{ kind: EventKind.WorkflowRunCancelled, payload: { runId: 'r', workflowId: workflow.id } }]
    const violations = checkTrace(workflow, badTrace)
    expect(violations.length).toBeGreaterThanOrEqual(1)
    expect(violations[0]?.reason).toMatch(/runState/u)
  })

  it('reports a violation for RunFailed with a step still running', () => {
    const workflow = dagWorkflow()
    // s1 started but not yet finished or failed → RunFailed must be rejected
    const badTrace = [
      { kind: EventKind.WorkflowRunStarted, payload: { runId: 'r', workflowId: workflow.id } },
      { kind: EventKind.WorkflowStepStarted, payload: { runId: 'r', stepId: 's1', workflowId: workflow.id } },
      { kind: EventKind.WorkflowRunFailed, payload: { runId: 'r', workflowId: workflow.id } },
    ]
    const violations = checkTrace(workflow, badTrace)
    expect(violations.length).toBeGreaterThanOrEqual(1)
    expect(violations[0]?.reason).toMatch(/no step still running/u)
  })
})
