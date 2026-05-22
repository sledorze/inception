import { createHash } from 'node:crypto'
import { DateTime, Effect, FileSystem, Option, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { jsonOk, parseBody, textErr, withRole } from '../adapters/driving/http/guards.ts'
import { AGENT_MD_PATH } from '../application/helpers/session.ts'
import { makeSubmitGoal } from '../application/submitGoal.ts'
import {
  AmendAgentMdBody,
  EventKind,
  FlagExchangeBody,
  GoalCompletedPayload,
  GoalSubmittedPayload,
} from '../domain/events.ts'
import { CorrelationId, makeSessionId, nextCorrelationId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import type { StoredEvent } from '../ports/driven/EventStore.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { GeorgesToolkit } from '../runtime/bind.ts'

export const flagExchangeRoute = HttpRouter.add(
  'POST',
  '/api/exchanges/:correlationId/flag',
  withRole('admin')(
    Effect.gen(function* () {
      const { correlationId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ correlationId: CorrelationId }))
      const body = yield* parseBody(FlagExchangeBody)
      if (body === null) {
        return textErr('missing note or severity', 422)
      }
      const store = yield* EventStore
      // Find the sessionId for this correlationId.
      const events = yield* store.query({ correlationId })
      const firstEvent = events[0]
      if (firstEvent === undefined) {
        return textErr('exchange not found', 404)
      }
      yield* store.append({
        actor: 'claude',
        correlationId,
        kind: EventKind.ExchangeFlagged,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { correlationId, note: body.note, severity: body.severity },
        schemaV: 1,
        sessionId: firstEvent.sessionId,
        storyRef: 'S8',
        tenantId: yield* CurrentTenantId,
      })
      return HttpServerResponse.empty({ status: 204 })
    }),
  ),
)

const PatternPayload = Schema.Struct({
  note: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
})
const PATTERN_MAX_EXAMPLES = 5

export const patternsRoute = HttpRouter.add(
  'GET',
  '/api/patterns',
  withRole('admin')(
    Effect.gen(function* () {
      const store = yield* EventStore
      const events = yield* store.query({})
      const flagged = events.filter(e => e.kind === EventKind.ExchangeFlagged || e.kind === EventKind.UserRejected)
      // Group by first 5 words of note/reason (naive bucketing).
      const buckets = new Map<
        string,
        { key: string; count: number; examples: string[]; firstSeen: string; lastSeen: string }
      >()
      for (const e of flagged) {
        const p = Schema.decodeUnknownOption(PatternPayload)(e.payload).pipe(
          Option.getOrElse(() => ({ note: undefined, reason: undefined })),
        )
        const text = p.note ?? p.reason ?? ''
        const key = text.split(/\s+/).slice(0, 5).join(' ').toLowerCase()
        const bucket = buckets.get(key)
        if (bucket === undefined) {
          buckets.set(key, {
            count: 1,
            examples: [e.correlationId],
            firstSeen: e.occurredAt,
            key,
            lastSeen: e.occurredAt,
          })
        } else {
          bucket.count++
          if (
            e.correlationId !== bucket.examples[bucket.examples.length - 1] &&
            bucket.examples.length < PATTERN_MAX_EXAMPLES
          ) {
            bucket.examples.push(e.correlationId)
          }
          if (e.occurredAt > bucket.lastSeen) {
            bucket.lastSeen = e.occurredAt
          }
        }
      }
      return jsonOk([...buckets.values()].toSorted((a, b) => b.count - a.count))
    }),
  ),
)

export const agentMdGetRoute = HttpRouter.add(
  'GET',
  '/api/agent-md',
  withRole('admin')(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const content = yield* fs.readFileString(AGENT_MD_PATH)
      return jsonOk({ content })
    }),
  ),
)

export const agentMdPatchRoute = HttpRouter.add(
  'PATCH',
  '/api/agent-md',
  withRole('admin')(
    Effect.gen(function* () {
      const body = yield* parseBody(AmendAgentMdBody)
      if (body === null) {
        return textErr('missing content or rationale', 422)
      }

      // 8.6: require at least one ExchangeFlagged or UserRejected event as rationale.
      const store = yield* EventStore
      const allEvents = yield* store.query({})
      const hasRationale = allEvents.some(
        e => e.kind === EventKind.ExchangeFlagged || e.kind === EventKind.UserRejected,
      )
      if (!hasRationale) {
        return textErr('amendment requires at least one flagged exchange or user rejection as rationale (L2.6)', 422)
      }

      const fs = yield* FileSystem.FileSystem
      const prevContent = yield* fs.readFileString(AGENT_MD_PATH)
      const prevHash = createHash('sha256').update(prevContent).digest('hex')
      const newHash = createHash('sha256').update(body.content).digest('hex')

      yield* fs.writeFileString(AGENT_MD_PATH, body.content)

      yield* store.append({
        actor: 'claude',
        correlationId: yield* nextCorrelationId,
        kind: EventKind.AgentMdAmended,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { newHash, patternIds: body.patternIds ?? [], prevHash, rationale: body.rationale },
        schemaV: 1,
        sessionId: makeSessionId('admin'),
        storyRef: 'S8',
        tenantId: yield* CurrentTenantId,
      })

      return jsonOk({ newHash, prevHash })
    }),
  ),
)

// Decode the text field from a GoalCompleted event, or null when the event is absent.
const extractCompletedText = (event: StoredEvent | undefined) =>
  event === undefined ?
    Effect.succeed<string | null>(null)
  : Schema.decodeUnknownEffect(GoalCompletedPayload)(event.payload).pipe(
      Effect.orDie,
      Effect.map(p => p.text),
    )

export const replayExchangeRoute = HttpRouter.add(
  'POST',
  '/api/exchanges/:correlationId/replay',
  withRole('admin')(
    Effect.gen(function* () {
      const { correlationId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ correlationId: CorrelationId }))
      const store = yield* EventStore
      const events = yield* store.query({ correlationId })
      const goalEvent = events.find(e => e.kind === EventKind.GoalSubmitted)
      if (goalEvent === undefined) {
        return textErr('original goal not found', 404)
      }
      const { goal, handleId } = yield* Schema.decodeUnknownEffect(GoalSubmittedPayload)(goalEvent.payload).pipe(
        Effect.orDie,
      )
      const originalText = yield* extractCompletedText(events.findLast(e => e.kind === EventKind.GoalCompleted))

      // Re-run with a fresh sessionId derived from the correlation prefix.
      const replaySessionId = makeSessionId(`replay-${correlationId.slice(0, 8)}`)
      const toolkit = yield* GeorgesToolkit
      const result = yield* makeSubmitGoal(toolkit)({ goal, handleId, sessionId: replaySessionId })
      const newEvents = yield* store.query({ correlationId: result.correlationId })
      const newText = yield* extractCompletedText(newEvents.findLast(e => e.kind === EventKind.GoalCompleted))

      return jsonOk({ after: newText, before: originalText, replayCorrelationId: result.correlationId })
    }),
  ),
)
