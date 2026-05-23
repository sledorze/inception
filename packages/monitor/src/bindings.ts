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

interface ToolSnapshotShape {
  readonly tools: readonly {
    readonly description: string
    readonly inputSchema: unknown
    readonly name: string
    readonly roles: readonly string[]
  }[]
}

const isToolSnapshot = (p: unknown): p is ToolSnapshotShape => {
  if (typeof p !== 'object' || p === null) {
    return false
  }
  const r = p as Record<string, unknown>
  if (!Array.isArray(r.tools)) {
    return false
  }
  return r.tools.every(t => {
    if (typeof t !== 'object' || t === null) {
      return false
    }
    const tr = t as Record<string, unknown>
    return (
      typeof tr.name === 'string' &&
      typeof tr.description === 'string' &&
      Array.isArray(tr.roles) &&
      tr.roles.every(role => typeof role === 'string')
    )
  })
}

/**
 * Return the most recent valid `ToolSnapshotPublished` payload, or `null` if
 * none exists. The Host is the only legitimate emitter; we filter by
 * `actor === 'host'` to reject any malicious shadow-emitter from a
 * compromised actor. Ordered by `occurredAt` (same rationale as
 * `computeBindings`).
 */
export const latestSnapshot = (events: readonly ObservedEvent[]): readonly MonitorBinding[] | null => {
  const candidates = events.filter(e => e.kind === 'ToolSnapshotPublished' && e.actor === 'host')
  if (candidates.length === 0) {
    return null
  }
  const ordered = [...candidates].toSorted((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  const latest = ordered.at(-1)
  if (latest === undefined || !isToolSnapshot(latest.payload)) {
    return null
  }
  return latest.payload.tools.map(t => ({
    description: t.description,
    inputSchema: t.inputSchema,
    name: t.name,
    roles: t.roles,
  }))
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
