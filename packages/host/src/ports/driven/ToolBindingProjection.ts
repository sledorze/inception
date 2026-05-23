/**
 * ToolBindingProjection — driven port (internal seam) for Phase 18 live-tier
 * binding propagation.
 *
 * Yields the current bound `ToolEntry` set on demand. Adapters that satisfy
 * this port include:
 *
 *   - `StaticToolBindingProjection.layer(seed)` — returns the seed verbatim.
 *   - `EventSourcedToolBindingProjection.layer(seed)` — merges seed + the
 *     `ToolRegistered` event stream on each read.
 *
 * Why a port (not just a function): late binding + low coupling. The
 * `ProjectedToolRegistry` adapter depends on this *service*, not on
 * `EventStore` directly — swapping projection strategies (or stubbing it in
 * tests) is one Layer call.
 */
import { Context, type Effect } from 'effect'
import type { ToolEntry } from '../../domain/toolEntry.ts'

export class ToolBindingProjection extends Context.Service<
  ToolBindingProjection,
  { readonly read: Effect.Effect<readonly ToolEntry[]> }
>()('@app/host/ports/driven/ToolBindingProjection') {}
