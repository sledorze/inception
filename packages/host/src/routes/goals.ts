import { Effect, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { jsonErr, jsonOk, parseBody, textErr, withRole, withTenant } from '../adapters/driving/http/guards.ts'
import { isSessionDeleted } from '../application/helpers/deleteSession.ts'
import { recordRejection } from '../application/rejectionPattern.ts'
import { makeSubmitGoal } from '../application/submitGoal.ts'
import {
  ClarifyRequestedPayload,
  EventKind,
  GoalCompletedPayload,
  RejectGoalBody,
  SubmitGoalBody,
} from '../domain/events.ts'
import { bootstrapSessionId, CorrelationId, nextSessionId } from '../domain/ids.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { GeorgesToolkit } from '../runtime/bind.ts'

export const submitGoalRoute = HttpRouter.add(
  'POST',
  '/api/goals',
  withTenant('enduser')(
    Effect.gen(function* () {
      const body = yield* parseBody(SubmitGoalBody)
      if (body === null) {
        return textErr('missing or invalid goal/handleId', 422)
      }
      const { goal, handleId, sessionId: reqSessionId } = body
      const toolkit = yield* GeorgesToolkit
      const sessionId = reqSessionId ?? (yield* nextSessionId)
      if (yield* isSessionDeleted(sessionId)) {
        return textErr('session deleted', 410)
      }
      const goalResult = yield* makeSubmitGoal(toolkit)({ goal, handleId, sessionId }).pipe(
        Effect.map(result => ({ _tag: 'ok' as const, ...result })),
        Effect.catchCause(() =>
          Effect.gen(function* () {
            const store = yield* EventStore
            const events = yield* store.query({ sessionId })
            const failedEvent = events.findLast(e => e.kind === EventKind.GoalFailed)
            return { _tag: 'failed' as const, correlationId: failedEvent?.correlationId ?? 'unknown' }
          }),
        ),
      )
      if (goalResult._tag === 'failed') {
        return jsonErr({ correlationId: goalResult.correlationId, error: 'goal_failed', sessionId }, 422)
      }
      const { correlationId } = goalResult
      const store = yield* EventStore
      const events = yield* store.query({ correlationId })
      const clarifyEvent = events.findLast(e => e.kind === EventKind.ClarifyRequested)
      if (clarifyEvent !== undefined) {
        const { question } = yield* Schema.decodeUnknownEffect(ClarifyRequestedPayload)(clarifyEvent.payload).pipe(
          Effect.orDie,
        )
        return jsonOk({ clarifyQuestion: question, correlationId, sessionId })
      }
      const completedEvent = events.findLast(e => e.kind === EventKind.GoalCompleted)
      const completedPayload =
        completedEvent !== undefined ?
          yield* Schema.decodeUnknownEffect(GoalCompletedPayload)(completedEvent.payload).pipe(Effect.orDie)
        : undefined
      return jsonOk({ correlationId, sessionId, ...completedPayload })
    }),
  ),
)

export const rejectGoalRoute = HttpRouter.add(
  'POST',
  '/api/goals/:correlationId/reject',
  withRole('enduser')(
    Effect.gen(function* () {
      const { correlationId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ correlationId: CorrelationId }))
      const body = yield* parseBody(RejectGoalBody)
      const { reason = 'no reason given', sessionId: rawSessionId } = body ?? {}
      const sessionId = rawSessionId ?? bootstrapSessionId
      yield* recordRejection({ correlationId, reason, sessionId, storyRef: 'S3' })
      return HttpServerResponse.empty({ status: 204 })
    }),
  ),
)
