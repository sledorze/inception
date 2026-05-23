/**
 * In-memory `HostStepRegistry` adapter.
 *
 * Composes a static `Record<key, Effect>` map into the port shape. Used by
 * both production (`bind.ts` registers the meta-loop effects) and tests
 * (which stub specific keys).
 */
import { Effect, Layer } from 'effect'
import { HostStepRegistry, type HostStepError } from '../../ports/driven/HostStepRegistry.ts'

export type HostStepBindings = Readonly<Record<string, Effect.Effect<void, HostStepError>>>

export const InMemoryHostStepRegistry = {
  layer: (bindings: HostStepBindings) =>
    Layer.effect(
      HostStepRegistry,
      Effect.succeed(
        HostStepRegistry.of({
          resolve: (key: string) => bindings[key],
        }),
      ),
    ),
}
