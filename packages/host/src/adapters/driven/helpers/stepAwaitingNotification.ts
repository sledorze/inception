/**
 * withStepAwaitingNotification — bridges local STM blocking to distributed event visibility.
 *
 * Architecture (user-stated invariant):
 *   STM is local (in-process) — blocks a fiber waiting for a condition change.
 *   Events are distributed — make that local block visible across boxes/Alfred.
 *
 * Pattern: fork a notification fiber that emits WorkflowStepAwaitingConnectivity
 * after `thresholdMs`. If the wrapped step completes before the threshold, the
 * fiber is interrupted and no event fires. If the step is still in-flight at
 * threshold time (e.g. suspended in STM awaiting LLM URL change), the event
 * is emitted so Alfred / monitoring can observe the stall.
 */
import { Clock, DateTime, Effect, Fiber } from 'effect'
import { EventKind } from '../../../domain/events.ts'
import { untracedSessionId } from '../../../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../../../domain/tracing.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'

const STORY_REF = 'S17' as const

export interface StepContext {
  readonly runId: string
  readonly stepId: string
  readonly workflowId: string
}

export const withStepAwaitingNotification = <A, E>(
  ctx: StepContext,
  thresholdMs: number,
  execute: Effect.Effect<A, E, EventStore>,
): Effect.Effect<A, E, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const correlationId = yield* CurrentCorrelationId
    const tenantId = yield* CurrentTenantId
    const startMs = yield* Clock.currentTimeMillis

    const notifyFiber = yield* Effect.forkChild(
      Effect.sleep(thresholdMs).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            const elapsedMs = (yield* Clock.currentTimeMillis) - startMs
            yield* store
              .append({
                actor: 'host',
                correlationId,
                kind: EventKind.WorkflowStepAwaitingConnectivity,
                occurredAt: DateTime.formatIso(yield* DateTime.now),
                payload: {
                  elapsedMs,
                  runId: ctx.runId,
                  stepId: ctx.stepId,
                  workflowId: ctx.workflowId,
                },
                schemaV: 1,
                sessionId: untracedSessionId,
                storyRef: STORY_REF,
                tenantId,
              })
              .pipe(Effect.orDie)
          }),
        ),
      ),
    )

    const result = yield* execute.pipe(Effect.onExit(() => Fiber.interrupt(notifyFiber)))

    return result
  })
