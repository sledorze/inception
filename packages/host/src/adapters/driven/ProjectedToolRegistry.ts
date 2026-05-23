/**
 * ProjectedToolRegistry — adapts a `ToolBindingProjection` to the `ToolRegistry` port.
 *
 * The smallest possible thing: pull the projection service from context, hand
 * its `read` reader to the shared registry factory. This adapter knows nothing
 * about EventStore, ToolRegistered events, or seed merging — those are the
 * projection's concerns. It only knows how to expose a reader as a registry.
 *
 *   composition root → `Layer.provide(ProjectedToolRegistry.layer, <projection>)`
 *     where <projection> is `StaticToolBindingProjection.layer(seed)` or
 *     `EventSourcedToolBindingProjection.layer(seed)`.
 */
import { Effect, Layer } from 'effect'
import { ToolBindingProjection } from '../../ports/driven/ToolBindingProjection.ts'
import { ToolRegistry } from '../../ports/driven/ToolRegistry.ts'
import { makeRegistryFromReader } from './helpers/makeToolRegistry.ts'

export const ProjectedToolRegistry = {
  layer: Layer.effect(
    ToolRegistry,
    Effect.gen(function* () {
      const projection = yield* ToolBindingProjection
      return makeRegistryFromReader(projection.read)
    }),
  ),
}
