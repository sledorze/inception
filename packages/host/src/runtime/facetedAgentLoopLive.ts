/**
 * FacetedAgentLoopLive — runtime adapter implementing the FacetedAgentLoop port.
 *
 * Lives in runtime/ (composition root) because it must import from both:
 *   - adapters/driving/GeorgesToolkit (RAW_HANDLERS, ToolkitServices)
 *   - application/helpers/runAgentLoop
 * Driven adapters cannot import from driving adapters (dep-cruiser: siblingsIsolated).
 *
 * Per-step attenuation (Miller facet):
 *   1. Use `brief.text` as the agent system prompt (no filesystem read).
 *   2. Build a subset Toolkit from `brief.tools` — LLM sees only those schemas.
 *   3. Narrow the PolicyGate to `brief.tools` names (defence-in-depth, L1.5).
 *   4. Wrap each raw handler with Effect.provide(narrowedCtx) → R = never.
 *   5. Run the agent loop with brief + subset toolkit.
 *
 * The full context (including LanguageModel) is captured once at layer build time.
 * PolicyGate and toolkit subset are derived per call from the brief.
 */
import { Context, Effect, Layer } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import { Toolkit } from 'effect/unstable/ai'
import type { LanguageModel } from 'effect/unstable/ai'
import type { AgentBrief } from '../application/helpers/runAgentLoop.ts'
import { runAgentLoop } from '../application/helpers/runAgentLoop.ts'
import type { CorrelationId } from '../domain/ids.ts'
import type { Brief } from '../domain/brief.ts'
import { FacetedAgentLoop } from '../ports/driven/FacetedAgentLoop.ts'
import { PolicyDenied, PolicyGate } from '../ports/driven/PolicyGate.ts'
import { RAW_HANDLERS, type ToolkitServices } from '../adapters/driving/GeorgesToolkit.ts'

type FacetedLoopCtx = ToolkitServices | LanguageModel.LanguageModel

export const FacetedAgentLoopLive = Layer.effect(
  FacetedAgentLoop,
  Effect.gen(function* () {
    const ctx = yield* Effect.context<FacetedLoopCtx>()

    const run = ({
      actor,
      brief,
      prompt,
      correlationId,
    }: {
      readonly actor: string
      readonly brief: Brief<readonly Tool.Any[]>
      readonly prompt: string
      readonly correlationId: CorrelationId
    }): Effect.Effect<string> =>
      Effect.gen(function* () {
        // Narrow PolicyGate to brief's tools (defence-in-depth, L1.5).
        const toolNames = new Set(brief.tools.map(t => t.name))
        const narrowedGate = PolicyGate.of({
          check: toolName =>
            toolNames.has(toolName) ?
              Effect.void
            : Effect.fail(new PolicyDenied({ reason: 'not permitted by step facet', toolName })),
          permit: () => Effect.void,
        })
        const narrowedCtx = Context.add(ctx, PolicyGate, narrowedGate)

        // Build subset toolkit — only brief.tools schemas are sent to the LLM.
        // Type cast is necessary: brief.tools is Tool.Any[] at the call site, but
        // the static tuple type is preserved at the brief definition site.
        const subsetToolkit = Toolkit.make(...(brief.tools as [Tool.Any, ...Tool.Any[]]))

        // Wrap each tool's raw handler with the narrowed context.
        const handlerRecord = Object.fromEntries(
          brief.tools.map(tool => {
            const raw = RAW_HANDLERS[tool.name as keyof typeof RAW_HANDLERS]
            return [
              tool.name,
              (...args: unknown[]) =>
                (raw as (...a: unknown[]) => Effect.Effect<unknown, unknown, ToolkitServices>)(...args).pipe(
                  Effect.provide(narrowedCtx),
                ),
            ]
          }),
        )
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const subsetHandlers = subsetToolkit.of(handlerRecord as any)
        const subsetLayer = subsetToolkit.toLayer(Effect.succeed(subsetHandlers))
        const subsetHandlersCtx = yield* Effect.scoped(Layer.build(subsetLayer))
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const toolkit = yield* Effect.provide(subsetToolkit as any, subsetHandlersCtx) as Effect.Effect<
          LanguageModel.ToolkitOption<Record<string, Tool.Any>, never, never>,
          never,
          never
        >

        const agentBrief: AgentBrief = {
          agentMd: brief.text,
          goal: prompt,
          handles: [],
          priorTurns: [],
          role: actor,
          tools: brief.tools.map(t => ({ description: t.description ?? t.name, name: t.name })),
        }

        // Tool.Any carries any in its handler R type, so runAgentLoop's inferred R is `any`
        // even after Effect.provide(ctx). Safe to cast: ctx covers all required services,
        // and handlers were already wrapped with Effect.provide(narrowedCtx) → R = never.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const response = yield* runAgentLoop(agentBrief, toolkit, correlationId).pipe(
          Effect.provide(ctx),
          Effect.orDie,
        ) as unknown as Effect.Effect<{ readonly text?: string }, never, never>
        return response.text ?? ''
      })

    return { run }
  }),
)
