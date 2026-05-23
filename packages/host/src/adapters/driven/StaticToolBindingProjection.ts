/**
 * StaticToolBindingProjection — yields a fixed seed verbatim.
 * Used in tests / contexts that don't care about runtime events.
 */
import { Effect, Layer } from 'effect'
import type { ToolEntry } from '../../domain/toolEntry.ts'
import { ToolBindingProjection } from '../../ports/driven/ToolBindingProjection.ts'

export const StaticToolBindingProjection = {
  layer: (seed: readonly ToolEntry[]) =>
    Layer.succeed(ToolBindingProjection, ToolBindingProjection.of({ read: Effect.succeed(seed) })),
}
