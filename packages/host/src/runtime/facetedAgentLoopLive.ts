/**
 * FacetedAgentLoopLive — runtime adapter implementing the FacetedAgentLoop port.
 *
 * Lives in runtime/ (composition root) because it must import from both:
 *   - adapters/driving/GeorgesToolkit (GeorgesToolkitLive, ToolkitServices)
 *   - application/helpers/runAgentLoop
 * Driven adapters cannot import from driving adapters (dep-cruiser: siblingsIsolated).
 *
 * Per-step attenuation (Miller facet):
 *   1. Read brief markdown from disk (briefRef = absolute path).
 *   2. Override the PolicyGate in the captured context with a narrowed gate (facet.tools).
 *   3. Rebuild GeorgesToolkitLive with the narrowed context (Layer.succeedContext).
 *   4. Run GeorgesToolkit Effect with the narrowed handlers → WithHandler<Tools>.
 *   5. Run the agent loop with the brief + narrowed toolkit.
 *
 * The full toolkit context (including LanguageModel) is captured once at layer
 * build time. PolicyGate is the only service overridden per call.
 */
import { Context, Effect, FileSystem, Layer } from 'effect'
import type { LanguageModel } from 'effect/unstable/ai'
import type { AgentBrief } from '../application/helpers/runAgentLoop.ts'
import { runAgentLoop } from '../application/helpers/runAgentLoop.ts'
import type { BriefRef, ToolName } from '../domain/identifiers.ts'
import type { CorrelationId } from '../domain/ids.ts'
import { FacetedAgentLoop } from '../ports/driven/FacetedAgentLoop.ts'
import { PolicyDenied, PolicyGate } from '../ports/driven/PolicyGate.ts'
import { GeorgesToolkit, GeorgesToolkitLive, type ToolkitServices } from '../adapters/driving/GeorgesToolkit.ts'

type FacetedLoopCtx = ToolkitServices | LanguageModel.LanguageModel

export const FacetedAgentLoopLive = Layer.effect(
  FacetedAgentLoop,
  Effect.gen(function* () {
    const ctx = yield* Effect.context<FacetedLoopCtx>()

    const run = ({
      actor,
      briefRef,
      tools,
      prompt,
      correlationId,
    }: {
      readonly actor: string
      readonly briefRef: BriefRef
      readonly tools: readonly ToolName[]
      readonly prompt: string
      readonly correlationId: CorrelationId
    }): Effect.Effect<string> =>
      Effect.gen(function* () {
        const fs = Context.get(ctx, FileSystem.FileSystem)
        const briefMd = yield* fs.readFileString(briefRef as string).pipe(Effect.orDie)

        const toolSet = new Set<string>(tools as readonly string[])
        const narrowedGate = PolicyGate.of({
          check: toolName =>
            toolSet.has(toolName) ?
              Effect.void
            : Effect.fail(new PolicyDenied({ reason: 'not permitted by step facet', toolName })),
          permit: () => Effect.void,
        })

        // Override PolicyGate in the captured context, then rebuild the toolkit with
        // the narrowed gate. Layer.succeedContext converts the Context to a Layer so
        // GeorgesToolkitLive can be provided with it.
        const narrowedCtx = Context.add(ctx, PolicyGate, narrowedGate)
        const narrowedContextLayer = Layer.succeedContext(narrowedCtx)
        const narrowedHandlersLayer = GeorgesToolkitLive.pipe(Layer.provide(narrowedContextLayer))
        const toolkit = yield* Effect.provide(GeorgesToolkit, narrowedHandlersLayer)

        const brief: AgentBrief = {
          agentMd: briefMd,
          goal: prompt,
          handles: [],
          priorTurns: [],
          role: actor,
          tools: (tools as readonly string[]).map(name => ({ description: name, name })),
        }

        // runAgentLoop needs LanguageModel in R; provide it from the captured context.
        const response = yield* runAgentLoop(brief, toolkit, correlationId).pipe(Effect.provide(ctx), Effect.orDie)
        return response.text ?? ''
      })

    return { run }
  }),
)
