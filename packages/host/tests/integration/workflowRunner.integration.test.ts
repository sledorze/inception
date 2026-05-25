/**
 * Integration acceptance test for Phase 17.1 — Effect-native runner + TriggerBus.
 *
 * Covers the end-to-end path:
 *   stored event → TriggerBus.dispatch → WorkflowRunner.run → EventStore trace events
 */
import { Effect, Layer, ManagedRuntime, Schema } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryTriggerBus } from '../../src/adapters/driven/InMemoryTriggerBus.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind, WorkflowRunCompletedPayload } from '../../src/domain/events.ts'
import { makeCorrelationId, makeSessionId } from '../../src/domain/ids.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { TriggerBus } from '../../src/ports/driven/TriggerBus.ts'
import type { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

type TestContext = EventStore | WorkflowStore | WorkflowRunner | TriggerBus

const makeLayer = (): Layer.Layer<TestContext> => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  const triggerBusLayer = InMemoryTriggerBus.layer.pipe(Layer.provide(workflowStoreLayer), Layer.provide(runnerLayer))
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, triggerBusLayer, sandboxLayer)
}

const eventWorkflow = (): Workflow => ({
  authoredBy: 'alfred',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-goal-watch',
  name: 'Goal Submitted Watcher',
  steps: [{ command: 'echo reacted', dependsOn: [], id: 'react', name: 'React to Goal', type: 'AUTO' }],
  trigger: { eventKind: EventKind.GoalSubmitted, kind: 'event' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

const fakeEvent = (kind: string) => ({
  actor: 'host' as const,
  contentHash: 'fakehash',
  correlationId: makeCorrelationId('test-corr'),
  id: 'fake-event-001',
  kind,
  occurredAt: '2026-01-01T00:00:00.000Z',
  payload: {},
  prevHash: 'genesis',
  schemaV: 1,
  sessionId: makeSessionId('test-session'),
  storyRef: 'TEST',
  tenantId: 'default',
})

describe('WorkflowRunner + TriggerBus integration', () => {
  let rt: ManagedRuntime.ManagedRuntime<TestContext, never>

  beforeEach(() => {
    rt = ManagedRuntime.make(makeLayer())
  })

  afterEach(() => rt.dispose())

  const run = <A>(effect: Effect.Effect<A, unknown, TestContext>) => rt.runPromise(effect)

  it('TriggerBus dispatches event-triggered workflows and returns run IDs', async () => {
    await run(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const triggerBus = yield* TriggerBus
        yield* wfStore.save(eventWorkflow())
        const runIds = yield* triggerBus.dispatch(fakeEvent(EventKind.GoalSubmitted))
        expect(runIds.length).toBe(1)
      }),
    )
  })

  it('TriggerBus returns empty list when no workflow matches the event kind', async () => {
    await run(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const triggerBus = yield* TriggerBus
        yield* wfStore.save(eventWorkflow())
        const runIds = yield* triggerBus.dispatch(fakeEvent('UnrelatedEvent'))
        expect(runIds.length).toBe(0)
      }),
    )
  })

  it('triggered workflow run emits WorkflowRunCompleted with correct workflowId', async () => {
    await run(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const triggerBus = yield* TriggerBus
        const eventStore = yield* EventStore
        yield* wfStore.save(eventWorkflow())
        yield* triggerBus.dispatch(fakeEvent(EventKind.GoalSubmitted))
        const events = yield* eventStore.query({ storyRef: 'S17' })
        const completedEvents = events.filter(e => e.kind === EventKind.WorkflowRunCompleted)
        expect(completedEvents.length).toBe(1)
        const payload = yield* Schema.decodeUnknownEffect(WorkflowRunCompletedPayload)(
          completedEvents[0]!.payload,
        ).pipe(Effect.orDie)
        expect(payload.workflowId).toBe('wf-goal-watch')
      }),
    )
  })

  it('manual-trigger workflow is not dispatched by TriggerBus event dispatch', async () => {
    const manualWf: Workflow = {
      ...eventWorkflow(),
      id: 'wf-manual',
      trigger: { kind: 'manual' },
    }
    await run(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const triggerBus = yield* TriggerBus
        yield* wfStore.save(manualWf)
        const runIds = yield* triggerBus.dispatch(fakeEvent(EventKind.GoalSubmitted))
        expect(runIds.length).toBe(0)
      }),
    )
  })

  it('all step events are observable via EventStore after a dispatched run', async () => {
    await run(
      Effect.gen(function* () {
        const wfStore = yield* WorkflowStore
        const triggerBus = yield* TriggerBus
        const eventStore = yield* EventStore
        yield* wfStore.save(eventWorkflow())
        yield* triggerBus.dispatch(fakeEvent(EventKind.GoalSubmitted))
        const events = yield* eventStore.query({ storyRef: 'S17' })
        const kinds = events.map(e => e.kind)
        expect(kinds).toContain(EventKind.WorkflowRunStarted)
        expect(kinds).toContain(EventKind.WorkflowStepStarted)
        expect(kinds).toContain(EventKind.WorkflowStepCompleted)
        expect(kinds).toContain(EventKind.WorkflowRunCompleted)
      }),
    )
  })
})
