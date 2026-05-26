/**
 * FacetedAgentLoop — driven port for per-step attenuated agent loops (Miller facet).
 *
 * `AgentWorkflowJudge` calls this port when a JUDGEMENT step has a `facet`.
 * The runtime adapter (`FacetedAgentLoopLive`) implements it by:
 *   1. Reading the brief from disk.
 *   2. Narrowing the PolicyGate to facet.tools.
 *   3. Building a per-step attenuated toolkit via buildToolkitFromCtx.
 *   4. Running runAgentLoop with the brief + narrowed toolkit.
 *
 * Context.Reference with a die default — existing tests that use AgentWorkflowJudge
 * without the facet path are unaffected (the default is never called).
 */
import { Context, Effect } from 'effect'
import type { CorrelationId } from '../../domain/ids.ts'
import type { BriefRef, ToolName } from '../../domain/identifiers.ts'

export interface FacetedAgentLoopService {
  readonly run: (args: {
    readonly actor: string
    readonly briefRef: BriefRef
    readonly tools: readonly ToolName[]
    readonly prompt: string
    readonly correlationId: CorrelationId
  }) => Effect.Effect<string>
}

export const FacetedAgentLoop = Context.Reference<FacetedAgentLoopService>('@app/host/ports/driven/FacetedAgentLoop', {
  defaultValue: () => ({
    run: () => Effect.die('FacetedAgentLoop not configured — provide FacetedAgentLoopLive'),
  }),
})
