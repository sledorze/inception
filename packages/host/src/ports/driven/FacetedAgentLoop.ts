/**
 * FacetedAgentLoop — driven port for per-step attenuated agent loops (Miller facet).
 *
 * `AgentWorkflowJudge` calls this port when a JUDGEMENT step has a `facet`.
 * The runtime adapter (`FacetedAgentLoopLive`) implements it by:
 *   1. Using `brief.text` as the agent system prompt.
 *   2. Building a subset toolkit from `brief.tools` (LLM sees only those schemas).
 *   3. Narrowing the PolicyGate to the brief's tool names (defence-in-depth).
 *   4. Running runAgentLoop with the brief + narrowed toolkit.
 *
 * Context.Reference with a die default — existing tests that use AgentWorkflowJudge
 * without the facet path are unaffected (the default is never called).
 */
import { Context, Effect } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import type { Brief } from '../../domain/brief.ts'
import type { CorrelationId } from '../../domain/ids.ts'

export interface FacetedAgentLoopService {
  readonly run: (args: {
    readonly actor: string
    readonly brief: Brief<readonly Tool.Any[]>
    readonly prompt: string
    readonly correlationId: CorrelationId
  }) => Effect.Effect<string>
}

export const FacetedAgentLoop = Context.Reference<FacetedAgentLoopService>('@app/host/ports/driven/FacetedAgentLoop', {
  defaultValue: () => ({
    run: () => Effect.die('FacetedAgentLoop not configured — provide FacetedAgentLoopLive'),
  }),
})
