/**
 * Conformance: runtime → Lean workflow-scheduler spec (17.4).
 *
 * Couples `formal/lean/WorkflowScheduler.lean` to the production adapter so
 * the spec stops being paper safety (AL.5). Two tests:
 *
 *  1. Positive: drive a real DAG workflow through `InMemoryWorkflowRunner`,
 *     harvest emitted scheduler events (WorkflowRun + WorkflowStep families),
 *     feed them through `checkTrace` — zero violations expected.
 *  2. Watch-the-guard-fire: a synthetic out-of-order trace must produce
 *     violations, proving the checker is not vacuously green.
 *
 * Adding a new transition to the runner (e.g. WorkflowRunCancelled) without
 * also updating `domain/workflowSchedulerSpec.ts` + the Lean file will fail
 * this test.
 */
import { Effect, Layer, ManagedRuntime } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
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

type TestContext = EventStore | WorkflowStore | WorkflowRunner

const makeLayer = (): Layer.Layer<TestContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer)
}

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

describe('workflow-scheduler spec ↔ runtime conformance', () => {
  let rt: ManagedRuntime.ManagedRuntime<TestContext, never>

  beforeEach(() => {
    rt = ManagedRuntime.make(makeLayer())
  })

  afterEach(() => rt.dispose())

  it('a real DAG run through InMemoryWorkflowRunner emits a spec-conformant trace', async () => {
    await rt.runPromise(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const runner = yield* WorkflowRunner
        const workflow = dagWorkflow()
        yield* wfStore.save(workflow)
        yield* runner
          .run(workflow, 'run-1')
          .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
        const trace = yield* harvestSchedulerEvents('run-1')

        // Must observe RunStarted, three (StepStarted + StepCompleted) pairs, RunCompleted.
        expect(trace.length).toBe(8)
        const violations = checkTrace(workflow, trace)
        expect(violations).toEqual([])
      }),
    )
  })

  it('reports violations when the trace contradicts the spec (watch the guard fire)', () => {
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
})
