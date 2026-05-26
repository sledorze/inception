import { Effect, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { jsonOk, parseBody, textErr, withRole, withTenant } from '../adapters/driving/http/guards.ts'
import { deleteSession, isSessionDeleted } from '../application/helpers/deleteSession.ts'
import { listSessions } from '../application/listSessions.ts'
import { renameConversation } from '../application/renameConversation.ts'
import { makeRespondToGoal } from '../application/respondToGoal.ts'
import { projectSessionTurns } from '../application/helpers/sessionTurns.ts'
import { EventKind, RenameConversationBody, RespondBody } from '../domain/events.ts'
import { SessionId } from '../domain/ids.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { GeorgesToolkit } from '../runtime/bind.ts'

export const sessionTurnsRoute = HttpRouter.add(
  'GET',
  '/api/sessions/:sessionId/turns',
  withTenant('enduser')(
    Effect.gen(function* () {
      const { sessionId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ sessionId: SessionId }))
      if (yield* isSessionDeleted(sessionId)) {
        return textErr('not found', 404)
      }
      const store = yield* EventStore
      const events = yield* store.query({ sessionId })
      // Fetch ScriptExecuted events (sessionId:'bootstrap') by correlationId join.
      // ScriptExecuted events are emitted under sessionId='bootstrap' (toolkit context gap);
      // they are associated to the correct turn via correlationId.
      const cids = [...new Set(events.map(e => e.correlationId))]
      const scriptEvents = yield* Effect.forEach(cids, cid => store.query({ correlationId: cid }), {
        concurrency: 'unbounded',
      }).pipe(Effect.map(rs => rs.flat().filter(e => e.kind === EventKind.ScriptExecuted)))
      const turns = yield* projectSessionTurns([...events, ...scriptEvents])
      return jsonOk(turns)
    }),
  ),
)

export const sessionRespondRoute = HttpRouter.add(
  'POST',
  '/api/sessions/:sessionId/respond',
  withTenant('enduser')(
    Effect.gen(function* () {
      const body = yield* parseBody(RespondBody)
      if (body === null) {
        return textErr('missing correlationId or answer', 422)
      }
      const { sessionId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ sessionId: SessionId }))
      if (yield* isSessionDeleted(sessionId)) {
        return textErr('session deleted', 410)
      }
      const { correlationId, answer } = body
      const toolkit = yield* GeorgesToolkit
      const result = yield* makeRespondToGoal(toolkit)(correlationId, answer, sessionId)
      return jsonOk(result)
    }),
  ),
)

export const sessionRenameRoute = HttpRouter.add(
  'POST',
  '/api/sessions/:sessionId/rename',
  withRole('enduser')(
    Effect.gen(function* () {
      const { sessionId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ sessionId: SessionId }))
      const body = yield* parseBody(RenameConversationBody)
      if (body === null) {
        return textErr('missing title', 422)
      }
      yield* renameConversation(sessionId, body.title)
      return HttpServerResponse.empty({ status: 204 })
    }),
  ),
)

export const sessionDeleteRoute = HttpRouter.add(
  'DELETE',
  '/api/sessions/:sessionId',
  withRole('enduser')(
    Effect.gen(function* () {
      const { sessionId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ sessionId: SessionId }))
      yield* deleteSession(sessionId)
      return HttpServerResponse.empty({ status: 204 })
    }),
  ),
)

export const listSessionsRoute = HttpRouter.add(
  'GET',
  '/api/sessions',
  withTenant('enduser')(Effect.map(listSessions, jsonOk)),
)

export const sessionEventsRoute = HttpRouter.add(
  'GET',
  '/api/sessions/:sessionId/events',
  withRole('admin')(
    Effect.gen(function* () {
      const { sessionId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ sessionId: SessionId }))
      const store = yield* EventStore
      const events = yield* store.query({ sessionId })
      // Strip raw payload bytes — return kind/actor/correlationId/occurredAt/id but not payload (L1.3).
      // Include payload only for display-safe kinds (not handle bytes).
      return jsonOk(
        events.map(e => ({
          actor: e.actor,
          correlationId: e.correlationId,
          id: e.id,
          kind: e.kind,
          occurredAt: e.occurredAt,
          payload:
            (
              e.kind === EventKind.GoalSubmitted ||
              e.kind === EventKind.GoalCompleted ||
              e.kind === EventKind.ClarifyRequested ||
              e.kind === EventKind.ClarifyAnswered ||
              e.kind === EventKind.ExchangeFlagged ||
              e.kind === EventKind.ScriptExecuted ||
              e.kind === EventKind.SessionDeleted ||
              e.kind === EventKind.WorkflowRunRequested ||
              e.kind === EventKind.WorkflowRunStarted ||
              e.kind === EventKind.WorkflowRunCompleted ||
              e.kind === EventKind.WorkflowRunFailed ||
              e.kind === EventKind.WorkflowStepStarted ||
              e.kind === EventKind.WorkflowStepCompleted ||
              e.kind === EventKind.WorkflowStepFailed ||
              e.kind === EventKind.WorkflowClueSurfaced ||
              e.kind === EventKind.WorkflowJudgementRendered ||
              e.kind === EventKind.LlmCallCompleted ||
              e.kind === EventKind.LlmReasoningCaptured
            ) ?
              e.payload
            : '[redacted]',
          sessionId: e.sessionId,
        })),
      )
    }),
  ),
)
