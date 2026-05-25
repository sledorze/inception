/**
 * StaticLlmRouter — single-model adapter for LlmRouter (17.7).
 *
 * Returns the same model for every role, resolved from LLM_MODEL env (same
 * default as OpenAiCompatLlmProvider). This preserves the current single-model
 * behaviour while making the choice a first-class port decision.
 *
 * Replace with a ROI-aware adapter (bandit, latency budget, …) once
 * L8ModelRoiComputed data has accumulated.
 */
import { Config, Effect, Layer } from 'effect'
import { LlmRouter } from '../../ports/driven/LlmRouter.ts'

const LLM_MODEL = Config.string('LLM_MODEL').pipe(Config.withDefault('qwopus3.6-35b-a3b-v1@q4_k_s'))

export const StaticLlmRouter = {
  layer: Layer.effect(
    LlmRouter,
    Effect.gen(function* () {
      const defaultModel = yield* LLM_MODEL
      return LlmRouter.of({
        route: _input => Effect.succeed({ model: defaultModel }),
      })
    }),
  ),
}
