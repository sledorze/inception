/**
 * Core agentic loop shared by all agent sessions (Georges, Alfred, …).
 *
 * Extracted from submitGoal.ts so that sibling application services (runAlfredAnalysis)
 * can drive the same LLM+tool loop with a different AgentBrief and a different toolkit layer.
 */
import { Cause, Effect, Option, Random } from 'effect'
import { AiError, LanguageModel } from 'effect/unstable/ai'
import type { LanguageModel as LanguageModelNS, Tool } from 'effect/unstable/ai'
import { canonicalJson } from '../../ports/driven/EventStore.ts'
import type { CorrelationId } from '../../domain/ids.ts'
import { CurrentCorrelationId } from '../../domain/tracing.ts'

// Max LLM rounds per goal to prevent infinite tool-call loops.
const MAX_AGENT_ROUNDS = 4

export type MsgEntry = { role: string; content: unknown }

export interface AgentBrief {
  readonly agentMd: string
  readonly goal: string
  readonly role: string
  readonly tools: readonly { name: string; description: string }[]
  readonly handles: readonly { id: string; schema: unknown; redactedSample: unknown }[]
  readonly priorTurns: readonly { goal: string; reply: string }[]
}

// §12 Bootstrap inventory: S6 session recall window. bootstrap=true; L3.5/S6. SPEC:459-463.
export const RECALL_WINDOW = 3

// Pure function — testable without Effect context.
// Message layout (most-stable → most-volatile) optimises llama.cpp prefix-KV reuse:
//   [0] system: agentMd verbatim — byte-identical across ALL requests; shared static cache root.
//   [1] system: session brief (role, handle schemas) — volatile per session, stable within it.
//   [2..N] prior turn pairs (user: goal, assistant: reply) — bounded to RECALL_WINDOW; curated
//          (no raw tool rounds) per L3.5/S6; oldest→newest; prefix stable until window slides.
//   [N+1] user: current goal
//   [N+2+] assistant/tool rounds appended by runAgentLoop (append-only, preserves prefix)
export const buildInitialMessages = (b: AgentBrief): MsgEntry[] => {
  const handleLines = b.handles.map(h => `- **${h.id}**: schema = ${canonicalJson(h.schema)}`)
  // Only instruct the LLM to call list-tools when list-tools is actually in the toolkit.
  // Faceted loops expose a subset toolkit — this prevents invalid tool calls on first round.
  const listToolsLine =
    b.tools.some(t => t.name === 'list-tools') ?
      [
        `Start by calling list-tools with role="${b.role}", then inspect the handle with fetch-handle-shape or run-script.`,
      ]
    : []
  const briefText = [
    '## Session brief',
    '',
    `Your active role in this session is: **${b.role}**`,
    `When calling tools that require a role parameter, always pass role="${b.role}".`,
    '',
    '### Data handles in scope',
    ...handleLines,
    '',
    'IMPORTANT: You MUST call tools to answer — never rely on general knowledge about the data.',
    ...listToolsLine,
    'If the goal is ambiguous, call `request-clarification` rather than guessing.',
  ].join('\n')

  const recallPairs: MsgEntry[] = b.priorTurns.flatMap(t => [
    { content: [{ text: t.goal, type: 'text' }], role: 'user' },
    { content: [{ text: t.reply, type: 'text' }], role: 'assistant' },
  ])

  return [
    { content: b.agentMd, role: 'system' },
    { content: briefText, role: 'system' },
    ...recallPairs,
    { content: [{ text: b.goal, type: 'text' }], role: 'user' },
  ]
}

// Runs generateText and converts ToolParameterValidationError into a failed tool-result
// message visible to the agent, so it can self-correct on the next round (P54).
// Without this, a missing required param surfaces as a 500.
// One recovery attempt only — a second consecutive validation error propagates normally.
//
// Effect.fn cannot wrap this function because TypeScript collapses generic type parameters
// when passing generic functions to higher-order wrappers (Args loses the Tools binding).
// Effect.withSpan is used instead to preserve the tracing span.
const generateWithRecovery = <Tools extends Record<string, Tool.Any>>(
  msgs: readonly MsgEntry[],
  toolkit: LanguageModelNS.ToolkitOption<Tools, never, never>,
  correlationId: CorrelationId,
) => {
  const callLlm = (m: readonly MsgEntry[]) =>
    Effect.provideService(
      LanguageModel.generateText({
        prompt: m as Parameters<typeof LanguageModel.generateText>[0]['prompt'],
        toolkit,
      }),
      CurrentCorrelationId,
      correlationId,
    )

  return callLlm(msgs).pipe(
    Effect.catchCause(cause => {
      const maybeErr = Cause.findErrorOption(cause)
      if (Option.isNone(maybeErr)) {
        return Effect.failCause(cause)
      }
      const err = maybeErr.value
      if (!AiError.isAiError(err)) {
        return Effect.failCause(cause)
      }
      if (err.reason._tag === 'ToolParameterValidationError') {
        const reason = err.reason
        return Effect.gen(function* () {
          const syntheticId = yield* Random.nextUUIDv4
          const recovery: readonly MsgEntry[] = [
            ...msgs,
            {
              content: [
                {
                  id: syntheticId,
                  name: reason.toolName,
                  params: reason.toolParams as unknown,
                  providerExecuted: false,
                  type: 'tool-call' as const,
                },
              ],
              role: 'assistant',
            },
            {
              content: [
                {
                  id: syntheticId,
                  isFailure: true,
                  name: reason.toolName,
                  result: reason.message,
                  type: 'tool-result' as const,
                },
              ],
              role: 'tool',
            },
          ]
          return yield* callLlm(recovery)
        })
      }
      // LLM called a tool not in the subset toolkit → schema decode fails → InvalidOutputError.
      // Inject a user message explaining the constraint and retry (one attempt, mirrors P54).
      if (err.reason._tag === 'InvalidOutputError') {
        return Effect.gen(function* () {
          const recovery: readonly MsgEntry[] = [
            ...msgs,
            {
              content: [
                {
                  text: 'Your previous response could not be processed — it may have referenced a tool that is not available in this session. Please respond with text only, or use one of the listed tools.',
                  type: 'text' as const,
                },
              ],
              role: 'user',
            },
          ]
          return yield* callLlm(recovery)
        })
      }
      return Effect.failCause(cause)
    }),
    Effect.withSpan('agentLoop.generateWithRecovery'),
  )
}

// Agentic loop: calls the LLM up to MAX_AGENT_ROUNDS times, appending tool results
// back into the prompt each round. Stops when the model makes no more tool calls or
// calls request-clarification. Models may emit reasoning text alongside tool calls
// (finish_reason=tool_calls) — text alone is not a stop signal.
export const runAgentLoop = <Tools extends Record<string, Tool.Any>>(
  brief: AgentBrief,
  toolkit: LanguageModelNS.ToolkitOption<Tools, never, never>,
  correlationId: CorrelationId,
) =>
  Effect.gen(function* () {
    let messages: MsgEntry[] = buildInitialMessages(brief)

    let response = yield* generateWithRecovery(messages, toolkit, correlationId)

    for (let round = 1; round < MAX_AGENT_ROUNDS; round++) {
      if (response.toolCalls.length === 0 || response.toolCalls.some(tc => tc.name === 'request-clarification')) {
        break
      }

      messages = [
        ...messages,
        {
          content: response.toolCalls.map(tc => ({
            id: tc.id,
            name: tc.name,
            params: tc.params as unknown,
            providerExecuted: tc.providerExecuted,
            type: 'tool-call' as const,
          })),
          role: 'assistant',
        },
        {
          content: response.toolResults.map(tr => ({
            id: tr.id,
            isFailure: tr.isFailure,
            name: tr.name,
            result: tr.encodedResult,
            type: 'tool-result' as const,
          })),
          role: 'tool',
        },
      ]

      response = yield* generateWithRecovery(messages, toolkit, correlationId)
    }

    return response
  })
