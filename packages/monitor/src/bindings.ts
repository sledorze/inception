/**
 * Monitor binding recomputation — independent of the Host's
 * `ToolBindingProjection` (L3.7, PAIN tool-binding-no-monitor-recomputation).
 *
 * Re-derives the bound `ToolEntry` set by folding the `ToolRegistered` event
 * stream from scratch (last-writer-wins by toolId). The Host adapter
 * `EventSourcedToolBindingProjection` performs the same fold; divergence
 * between the two implementations is what makes cross-domain corroboration
 * meaningful. As with `signals.ts`, this module must NOT import from
 * `packages/host/src/adapters/` or `packages/host/src/domain/` — that would
 * collapse the two trust domains and defeat the recomputation.
 */
import type { ObservedEvent } from '@app/host/src/ports/driving/ObservabilityGateway.ts'

export interface MonitorBinding {
  readonly description: string
  readonly inputSchema: unknown
  readonly name: string
  readonly roles: readonly string[]
}

interface ToolRegisteredShape {
  readonly description: string
  readonly inputSchema: unknown
  readonly roles: readonly string[]
  readonly toolId: string
}

const isToolRegistered = (p: unknown): p is ToolRegisteredShape => {
  if (typeof p !== 'object' || p === null) {
    return false
  }
  const r = p as Record<string, unknown>
  return (
    typeof r.toolId === 'string' &&
    typeof r.description === 'string' &&
    Array.isArray(r.roles) &&
    r.roles.every(role => typeof role === 'string')
  )
}

export const computeBindings = (events: readonly ObservedEvent[]): readonly MonitorBinding[] => {
  // Sort by occurredAt so last-writer-wins is independent of the
  // ObservabilityGateway adapter's emission order (PAIN
  // monitor-bindings-assumes-chronological-order). Stable sort suffices —
  // same-timestamp ties keep input order, which matches EventStore append order.
  const ordered = [...events].toSorted((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  const merged = new Map<string, MonitorBinding>()
  for (const event of ordered) {
    if (event.kind !== 'ToolRegistered') {
      continue
    }
    if (!isToolRegistered(event.payload)) {
      continue
    }
    merged.set(event.payload.toolId, {
      description: event.payload.description,
      inputSchema: event.payload.inputSchema,
      name: event.payload.toolId,
      roles: event.payload.roles,
    })
  }
  return [...merged.values()]
}
