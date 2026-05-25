/**
 * Protocol contract test for the TriggerBus port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 *
 * Contract:
 *   dispatch(event) → run IDs for matching event-triggered workflows
 *   dispatch(event) → [] when no workflow matches (kind mismatch or manual trigger)
 */
import { Effect, Layer, ManagedRuntime } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemoryTriggerBus } from '../../src/adapters/driven/InMemoryTriggerBus.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId, makeSessionId } from '../../src/domain/ids.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import type { EventStore } from '../../src/ports/driven/EventStore.ts'
import { TriggerBus } from '../../src/ports/driven/TriggerBus.ts'
import type { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

type BusContext = TriggerBus | WorkflowStore | WorkflowRunner | EventStore

function makeInMemoryLayer(): Layer.Layer<BusContext> {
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
  const triggerBusLayer = InMemoryTriggerBus.layer.pipe(Layer.provide(workflowStoreLayer), Layer.provide(runnerLayer))
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, triggerBusLayer, sandboxLayer)
}

const fakeEvent = (kind: string) => ({
  actor: 'host' as const,
  contentHash: 'testhash',
  correlationId: makeCorrelationId('proto-corr'),
  id: 'proto-event-001',
  kind,
  occurredAt: '2026-01-01T00:00:00.000Z',
  payload: {},
  prevHash: 'genesis',
  schemaV: 1,
  sessionId: makeSessionId('proto-session'),
  storyRef: 'TEST',
  tenantId: 'default',
})

const eventWorkflow = (id: string, eventKind: string): Workflow => ({
  authoredBy: 'alfred',
  createdAt: '2026-01-01T00:00:00.000Z',
  id,
  name: 'Event Watcher',
  steps: [{ command: 'echo ok', dependsOn: [], id: 'step-1', name: 'Step', type: 'AUTO' }],
  trigger: { eventKind, kind: 'event' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

const manualWorkflow = (): Workflow => ({
  ...eventWorkflow('wf-manual', EventKind.GoalSubmitted),
  id: 'wf-manual',
  trigger: { kind: 'manual' },
})

function runContract(name: string, makeLayer: () => Layer.Layer<BusContext>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<BusContext, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })
    afterEach(() => rt.dispose())

    const run = <A>(eff: Effect.Effect<A, unknown, BusContext>) => rt.runPromise(eff)

    it('dispatch returns run IDs for matching event-triggered workflows', async () => {
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const bus = yield* TriggerBus
          yield* store.save(eventWorkflow('wf-a', EventKind.GoalSubmitted))
          const runIds = yield* bus.dispatch(fakeEvent(EventKind.GoalSubmitted))
          expect(runIds.length).toBe(1)
          expect(typeof runIds[0]).toBe('string')
        }),
      )
    })

    it('dispatch returns [] when event kind does not match any workflow trigger', async () => {
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const bus = yield* TriggerBus
          yield* store.save(eventWorkflow('wf-b', EventKind.GoalSubmitted))
          const runIds = yield* bus.dispatch(fakeEvent('UnrelatedEvent'))
          expect(runIds.length).toBe(0)
        }),
      )
    })

    it('manual-trigger workflows are not dispatched by event dispatch', async () => {
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const bus = yield* TriggerBus
          yield* store.save(manualWorkflow())
          const runIds = yield* bus.dispatch(fakeEvent(EventKind.GoalSubmitted))
          expect(runIds.length).toBe(0)
        }),
      )
    })

    it('dispatch runs multiple matching workflows and returns all run IDs', async () => {
      await run(
        Effect.gen(function* () {
          const store = yield* WorkflowStore
          const bus = yield* TriggerBus
          yield* store.save(eventWorkflow('wf-c1', EventKind.GoalSubmitted))
          yield* store.save(eventWorkflow('wf-c2', EventKind.GoalSubmitted))
          const runIds = yield* bus.dispatch(fakeEvent(EventKind.GoalSubmitted))
          expect(runIds.length).toBe(2)
        }),
      )
    })

    it('dispatch against empty workflow store returns []', async () => {
      await run(
        Effect.gen(function* () {
          const bus = yield* TriggerBus
          const runIds = yield* bus.dispatch(fakeEvent(EventKind.GoalSubmitted))
          expect(runIds.length).toBe(0)
        }),
      )
    })
  })
}

runContract('TriggerBus — InMemoryTriggerBus adapter', makeInMemoryLayer)
