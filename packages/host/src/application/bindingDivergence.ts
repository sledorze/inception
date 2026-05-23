/**
 * Binding divergence detection (L3.7, L3.10).
 *
 * The Monitor independently recomputes the bound tool set from the
 * `ToolRegistered` event stream (see `packages/monitor/src/bindings.ts`)
 * and compares it to the Host's `ToolBindingProjection.read` snapshot.
 *
 * Any tool that appears in only one of the two sets — or that appears in
 * both with a different descriptor — is a divergence. For each diverging
 * tool a `BindingDivergence` event is appended with `actor='monitor'`;
 * the event escalates to the External Witness pool (§6, L3.10).
 *
 * Closes PAIN `tool-binding-no-monitor-recomputation` — before this module,
 * `ToolBindingProjection` had no cross-domain recomputation and divergence
 * was silent.
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../domain/events.ts'
import type { ToolEntry } from '../domain/toolEntry.ts'
import { makeCorrelationId, makeSessionId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

const entryFingerprint = (entry: ToolEntry): string =>
  `${entry.description}|${entry.roles.toSorted().join(',')}|${JSON.stringify(entry.inputSchema)}`

const indexByName = (entries: readonly ToolEntry[]): ReadonlyMap<string, ToolEntry> =>
  new Map(entries.map(e => [e.name, e]))

// Accepts a plain string so the Monitor (a separate trust domain that may
// not import from packages/host/src/domain/) can call us without a brand
// constructor. Brand-applied at the boundary inside the function.
export const checkBindingDivergence = (
  sessionIdInput: string,
  hostBindings: readonly ToolEntry[],
  monitorBindings: readonly ToolEntry[],
): Effect.Effect<readonly string[], never, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const tenantId = yield* CurrentTenantId
    const sessionId = makeSessionId(sessionIdInput)
    const hostByName = indexByName(hostBindings)
    const monitorByName = indexByName(monitorBindings)
    const allNames = new Set<string>([...hostByName.keys(), ...monitorByName.keys()])
    const divergences: string[] = []

    for (const toolId of allNames) {
      const h = hostByName.get(toolId)
      const m = monitorByName.get(toolId)
      const hostFingerprint = h === undefined ? null : entryFingerprint(h)
      const monitorFingerprint = m === undefined ? null : entryFingerprint(m)

      let reason: 'host-only' | 'monitor-only' | 'descriptor-mismatch' | null
      if (h !== undefined && m === undefined) {
        reason = 'host-only'
      } else if (h === undefined && m !== undefined) {
        reason = 'monitor-only'
      } else if (hostFingerprint !== monitorFingerprint) {
        reason = 'descriptor-mismatch'
      } else {
        reason = null
      }

      if (reason === null) {
        continue
      }

      divergences.push(toolId)
      yield* store.append({
        actor: 'monitor',
        correlationId: makeCorrelationId(`monitor-binding-divergence-${toolId}-${sessionId}`),
        kind: EventKind.BindingDivergence,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: {
          hostFingerprint,
          monitorFingerprint,
          reason,
          toolId,
        },
        schemaV: 1,
        sessionId,
        storyRef: 'supervision',
        tenantId,
      })
    }

    return divergences as readonly string[]
  }).pipe(Effect.orDie)
