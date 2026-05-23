/**
 * Alfred Coach analysis service (S5).
 *
 * Drives the same runAgentLoop as submitGoal but with Alfred's brief:
 *   - agentMd = alfred.md (independent system prompt)
 *   - role = 'coach' (restricted PolicyGate enforced in alfredLayer)
 *   - no handles, no priorTurns (trace-read only)
 *
 * Emits AlfredAnalysisStarted → [tool calls] → AlfredAnalysisCompleted|Failed.
 * Error messages are scrubbed (no Cause.pretty — avoids P76 stack-trace leakage).
 */
import { Cause, Clock, DateTime, Effect, Option } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import type { LanguageModel as LanguageModelNS } from 'effect/unstable/ai'
import type { AgentBrief } from './helpers/runAgentLoop.ts'
import { EventKind } from '../domain/events.ts'
import { makeSessionId, nextCorrelationId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { ToolRegistry } from '../ports/driven/ToolRegistry.ts'
import { ALFRED_MD_PATH, readAlfredMd } from './helpers/session.ts'
import { runAgentLoop } from './helpers/runAgentLoop.ts'

export interface AlfredAnalysisInput {
  readonly analysisId: string
  readonly hint?: string
  readonly sessionId: string
}

export const makeRunAlfredAnalysis = <Tools extends Record<string, Tool.Any>>(
  toolkit: LanguageModelNS.ToolkitOption<Tools, never, never>,
) =>
  Effect.fn('application.runAlfredAnalysis')(function* (s: AlfredAnalysisInput) {
    const correlationId = yield* nextCorrelationId
    const store = yield* EventStore
    const tenantId = yield* CurrentTenantId
    const sessionId = makeSessionId(s.sessionId)
    const startMs = yield* Clock.currentTimeMillis

    yield* store.append({
      actor: 'alfred',
      correlationId,
      kind: EventKind.AlfredAnalysisStarted,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { analysisId: s.analysisId, sessionId: s.sessionId },
      schemaV: 1,
      sessionId,
      storyRef: 'S5',
      tenantId,
    })

    const alfredMd = yield* readAlfredMd({ path: ALFRED_MD_PATH })

    const registry = yield* ToolRegistry
    const tools = yield* registry.listTools('coach')

    const goalText =
      s.hint !== undefined && s.hint.trim().length > 0 ?
        `Analyse recent event traces. Focus: ${s.hint}`
      : 'Analyse recent event traces and determine whether agent.md should be amended.'

    const brief: AgentBrief = {
      agentMd: alfredMd,
      goal: goalText,
      handles: [],
      priorTurns: [],
      role: 'coach',
      tools: tools.map(t => ({ description: t.description, name: t.name })),
    }

    yield* runAgentLoop(brief, toolkit, correlationId).pipe(
      Effect.onError(cause => {
        const detail = Option.match(Cause.findErrorOption(cause), {
          onNone: () => 'internal error',
          onSome: (e: unknown) => (e instanceof Error ? e.message : String(e)),
        })
        return DateTime.now.pipe(
          Effect.flatMap(now =>
            store.append({
              actor: 'alfred',
              correlationId,
              kind: EventKind.AlfredAnalysisFailed,
              occurredAt: DateTime.formatIso(now),
              payload: {
                analysisId: s.analysisId,
                detail,
                error: 'alfred_analysis_failed',
                sessionId: s.sessionId,
              },
              schemaV: 1,
              sessionId,
              storyRef: 'S5',
              tenantId,
            }),
          ),
          Effect.orDie,
        )
      }),
    )

    const endMs = yield* Clock.currentTimeMillis

    // Count WorkingMethodEditProposed events emitted during this analysis session.
    // These are emitted with actor:'alfred' via CurrentSessionActor override in alfredLayer.
    const sessionEvents = yield* store.query({ correlationId })
    const proposalCount = sessionEvents.filter(e => e.kind === EventKind.WorkingMethodEditProposed).length

    yield* store.append({
      actor: 'alfred',
      correlationId,
      kind: EventKind.AlfredAnalysisCompleted,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: {
        analysisId: s.analysisId,
        durationMs: endMs - startMs,
        proposalCount,
        sessionId: s.sessionId,
      },
      schemaV: 1,
      sessionId,
      storyRef: 'S5',
      tenantId,
    })

    return { analysisId: s.analysisId, proposalCount, sessionId: s.sessionId }
  })
