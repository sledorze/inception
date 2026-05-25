/**
 * LlmRouter driven port (17.7).
 *
 * Decouples model selection from the provider — the router decides which model
 * handles a request based on role and accumulated ROI data. The StaticLlmRouter
 * adapter reads a role→model env map and always returns the configured default.
 * Future adapters can use LlmCallCompleted + L8ModelRoiComputed history to route
 * dynamically (bandit, latency-budget-aware, etc.).
 */
import type { Effect } from 'effect'
import { Context } from 'effect'

export class LlmRouter extends Context.Service<
  LlmRouter,
  {
    readonly route: (input: {
      readonly hint?: string
      readonly role: 'alfred' | 'claude' | 'georges'
    }) => Effect.Effect<{ readonly model: string }>
  }
>()('@app/host/ports/driven/LlmRouter') {}
