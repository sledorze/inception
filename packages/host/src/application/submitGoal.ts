import { Cause, DateTime, Effect, Option } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import type { LanguageModel as LanguageModelNS } from 'effect/unstable/ai'
import { EventKind } from '../domain/events.ts'
import { bootstrapSessionId, nextCorrelationId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { DataHandleRegistry } from '../ports/driven/DataHandle.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { ToolRegistry } from '../ports/driven/ToolRegistry.ts'
import type { GoalSubmission } from '../ports/driving/UserGateway.ts'
import { checkQuarantine } from './quarantine.ts'
import { checkSessionDeleted } from './deleteSession.ts'
import { inferConversationTitle } from './inferConversationTitle.ts'
import { AGENT_MD_PATH, readAgentMd } from './session.ts'
import { projectSessionTurns } from './sessionTurns.ts'
export { type AgentBrief, buildInitialMessages } from './runAgentLoop.ts'
import type { AgentBrief } from './runAgentLoop.ts'
import { runAgentLoop } from './runAgentLoop.ts'

// §12 Bootstrap inventory: S6 session recall window. bootstrap=true; L3.5/S6. SPEC:459-463.
export const RECALL_WINDOW = 3

// The toolkit is injected by the caller (main.ts or tests) to keep this service
// free of adapter imports (L2.14 application-layer-purity rule).
export const makeSubmitGoal = <Tools extends Record<string, Tool.Any>>(
  toolkit: LanguageModelNS.ToolkitOption<Tools, never, never>,
) =>
  Effect.fn('application.submitGoal')(function* (s: GoalSubmission) {
    const sessionId = s.sessionId ?? bootstrapSessionId
    const correlationId = yield* nextCorrelationId
    const store = yield* EventStore
    const tenantId = yield* CurrentTenantId

    // Block deleted sessions before touching the LLM.
    yield* checkSessionDeleted(sessionId)
    // L2.3: block cycles for quarantined sessions before touching the LLM.
    yield* checkQuarantine(sessionId)

    yield* store.append({
      actor: 'user',
      correlationId,
      kind: EventKind.GoalSubmitted,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { goal: s.goal, handleId: s.handleId },
      schemaV: 1,
      sessionId,
      storyRef: 'S1',
      tenantId,
    })

    const agentMd = yield* readAgentMd({ path: AGENT_MD_PATH })

    // Load prior completed turns for Host-curated session recall (S6/L3.5, §12: RECALL_WINDOW=3).
    // Query after GoalSubmitted append: the current turn has no reply yet, so the flatMap
    // filter excludes it; the correlationId guard is belt-and-braces.
    const priorEvents = yield* store.query({ sessionId })
    const priorTurns = (yield* projectSessionTurns(priorEvents))
      .filter(t => t.correlationId !== correlationId)
      .flatMap(t => (t.reply !== undefined ? [{ goal: t.goal, reply: t.reply }] : []))
      .slice(-RECALL_WINDOW)

    // Build session brief: enumerate available tools and fetch the handle shape.
    // Both ToolRegistry and DataHandleRegistry are driven ports (L2.14-clean).
    const registry = yield* ToolRegistry
    const handleReg = yield* DataHandleRegistry
    const tools = yield* registry.listTools('enduser')
    const handleShape = yield* handleReg.get(s.handleId).pipe(
      Effect.flatMap(h => h.fetchShape()),
      Effect.map(shape => [{ id: s.handleId, redactedSample: shape.redactedSample, schema: shape.schema }]),
      // Degrade gracefully: omit handle from brief if revoked or unavailable.
      Effect.orElseSucceed(() => [] as { id: string; schema: unknown; redactedSample: unknown }[]),
    )

    const brief: AgentBrief = {
      agentMd,
      goal: s.goal,
      handles: handleShape,
      priorTurns,
      role: 'enduser',
      tools: tools.map(t => ({ description: t.description, name: t.name })),
    }

    const response = yield* runAgentLoop(brief, toolkit, correlationId).pipe(
      Effect.onError(cause =>
        DateTime.now.pipe(
          Effect.flatMap(now =>
            store.append({
              actor: 'host',
              correlationId,
              kind: EventKind.GoalFailed,
              occurredAt: DateTime.formatIso(now),
              payload: {
                detail: Option.match(Cause.findErrorOption(cause), {
                  onNone: () => 'agent loop failed',
                  onSome: e => (e instanceof Error ? e.message : String(e)),
                }),
                error: 'agent_loop_failed',
              },
              schemaV: 1,
              sessionId,
              storyRef: 'S1',
              tenantId,
            }),
          ),
          Effect.orDie,
        ),
      ),
    )

    // Query by correlationId only: ClarifyRequested events are emitted with
    // sessionId='bootstrap' by the toolkit handler (sessionId not yet propagated
    // into tool context). Querying by correlationId is safe — each correlationId
    // is unique per goal submission.
    const events = yield* store.query({ correlationId })
    const clarifyPending = events.some(e => e.kind === EventKind.ClarifyRequested)

    if (!clarifyPending) {
      yield* store.append({
        actor: 'host',
        correlationId,
        kind: EventKind.GoalCompleted,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { text: response.text },
        schemaV: 1,
        sessionId,
        storyRef: 'S1',
        tenantId,
      })

      // S6: infer a title from the first turn only.
      // priorEvents (queried after GoalSubmitted append) contains the current goal;
      // length === 1 means this is the session's very first goal.
      const isFirstTurn = priorEvents.filter(e => e.kind === EventKind.GoalSubmitted).length === 1
      if (isFirstTurn) {
        yield* Effect.forkDetach(
          inferConversationTitle({ correlationId, goal: s.goal, response: response.text, sessionId }).pipe(
            Effect.ignoreCause,
          ),
        )
      }
    }

    return { correlationId, sessionId }
  })
