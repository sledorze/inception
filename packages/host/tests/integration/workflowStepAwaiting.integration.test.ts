/**
 * RED → GREEN: WorkflowStepAwaitingConnectivity event emission.
 *
 * Architectural invariant (user-stated):
 *   STM blocks the LOCAL fiber — within-process coordination.
 *   Events make that block VISIBLE to distributed observers (other boxes, Alfred).
 *
 * This test validates the bridge: when a step's execution is delayed beyond
 * STEP_AWAITING_THRESHOLD_MS, a WorkflowStepAwaitingConnectivity event appears
 * in the EventStore.  If the step completes before the threshold, no event fires.
 */
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { assert, describe, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { withStepAwaitingNotification } from '../../src/adapters/driven/helpers/stepAwaitingNotification.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const THRESHOLD_MS = 5_000

const withTestCtx = <A, E, R>(eff: Effect.Effect<A, E, R>) =>
  eff.pipe(
    Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')),
    Effect.provideService(CurrentTenantId, 'default'),
    Effect.provide(InMemoryEventStore.layer),
  )

describe('WorkflowStepAwaitingConnectivity — threshold notification', () => {
  it.effect('emits event when step execution exceeds threshold', () =>
    withTestCtx(
      Effect.gen(function* () {
        const store = yield* EventStore

        // Slow step: blocks for 10 s (well beyond THRESHOLD_MS = 5 s)
        const slowStep = Effect.sleep('10 seconds')

        const fiber = yield* Effect.forkChild(
          withStepAwaitingNotification(
            { runId: 'run-001', stepId: 'step-slow', workflowId: 'wf-test' },
            THRESHOLD_MS,
            slowStep,
          ),
        )

        // Advance TestClock past the threshold — notification fiber wakes up and emits
        yield* TestClock.adjust('6 seconds')

        const events = yield* store.query({})
        const awaitingEvents = events.filter(e => e.kind === EventKind.WorkflowStepAwaitingConnectivity)
        assert.strictEqual(awaitingEvents.length, 1, 'expected exactly one awaiting event')
        const payload = awaitingEvents[0]?.payload as Record<string, unknown>
        assert.strictEqual(payload['stepId'], 'step-slow')
        assert.strictEqual(payload['workflowId'], 'wf-test')
        assert.strictEqual(payload['runId'], 'run-001')
        assert.ok((payload['elapsedMs'] as number) >= THRESHOLD_MS)

        yield* Fiber.interrupt(fiber)
      }),
    ),
  )

  it.effect('does NOT emit event when step completes before threshold', () =>
    withTestCtx(
      Effect.gen(function* () {
        const store = yield* EventStore

        // Fast step: completes immediately
        yield* withStepAwaitingNotification(
          { runId: 'run-002', stepId: 'step-fast', workflowId: 'wf-test' },
          THRESHOLD_MS,
          Effect.void,
        )

        // Even after advancing the clock, the notification fiber was already interrupted
        yield* TestClock.adjust('6 seconds')

        const events = yield* store.query({})
        const awaitingEvents = events.filter(e => e.kind === EventKind.WorkflowStepAwaitingConnectivity)
        assert.strictEqual(awaitingEvents.length, 0, 'no awaiting event for fast step')
      }),
    ),
  )
})
