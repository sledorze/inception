/**
 * Monitor daemon core (L3.7, L3.10).
 *
 * Reads events via ObservabilityGateway, randomly selects a subset of sessions
 * that have been evaluated by the Supervisor (have SupervisorTrip events), and
 * independently recomputes signals for those sessions.
 *
 * Divergence = Monitor result disagrees with the presence/absence of a
 * SupervisorTrip event for a given (sessionId, riskId) pair. On divergence,
 * emits a SupervisorDivergence event with actor='monitor' to EventStore.
 */
import { Effect } from 'effect'
import { checkBindingDivergence } from '@app/host/src/application/bindingDivergence.ts'
import { checkSupervisorDivergence } from '@app/host/src/application/supervisorDivergence.ts'
import { ObservabilityGateway } from '@app/host/src/ports/driving/ObservabilityGateway.ts'
import type { SignalResult } from '@app/host/src/ports/driven/Supervisor.ts'
import { computeBindings, latestSnapshot } from './bindings.ts'
import { computeSignals } from './signals.ts'

const RANDOM_SUBSET_FRACTION = 0.5
const GLOBAL_BINDING_SESSION = 'global'

function selectRandomSubset<T>(items: readonly T[], fraction: number): T[] {
  return items.filter(() => Math.random() < fraction)
}

export const runOneCycle = Effect.gen(function* () {
  const gateway = yield* ObservabilityGateway

  const allEvents = yield* gateway.query({})

  // Group events by sessionId.
  const sessionMap = new Map<string, typeof allEvents>()
  for (const event of allEvents) {
    const existing = sessionMap.get(event.sessionId) ?? []
    sessionMap.set(event.sessionId, [...existing, event])
  }

  // Only evaluate sessions the Supervisor has already evaluated (has any SupervisorTrip).
  const evaluatedSessions = [...sessionMap.entries()].filter(([, events]) =>
    events.some(e => e.kind === 'SupervisorTrip' && e.actor === 'supervisor'),
  )

  const subset = selectRandomSubset(evaluatedSessions, RANDOM_SUBSET_FRACTION)

  const divergences: string[] = []

  for (const [sessionId, sessionEvents] of subset) {
    const monitorResults = computeSignals(sessionId, sessionEvents)

    // Infer Supervisor results from SupervisorTrip events: tripped = trip event exists.
    const supervisorTrippedIds = new Set(
      sessionEvents
        .filter(e => e.kind === 'SupervisorTrip' && e.actor === 'supervisor')
        .map(e => (e.payload as { riskId: string }).riskId),
    )

    // Synthesize supervisor SignalResults from the inferred trip set so the
    // host-side `checkSupervisorDivergence` can do the comparison + emission
    // without the monitor having to construct branded EventStore payloads.
    const supervisorResults: readonly SignalResult[] = monitorResults.map(r => ({
      currentValue: r.currentValue,
      riskId: r.riskId,
      sessionId: r.sessionId,
      threshold: r.threshold,
      tripped: supervisorTrippedIds.has(r.riskId),
    }))

    const sessionDivergences = yield* checkSupervisorDivergence(sessionId, supervisorResults, monitorResults)
    for (const riskId of sessionDivergences) {
      divergences.push(`${sessionId}:${riskId}`)
    }
  }

  // Binding cross-check (PAIN binding-divergence-monitor-comparison-inert).
  // Host publishes its live tool registry as `ToolSnapshotPublished` events;
  // we read the most recent one and compare against our own event-fold.
  // When no snapshot has ever been published, skip the check rather than
  // claim a false divergence — the Host emitter (`host-toolsnapshot-publisher-
  // not-wired`) is itself a separate PAIN.
  const hostSnapshot = latestSnapshot(allEvents)
  if (hostSnapshot !== null) {
    const monitorBindings = computeBindings(allEvents)
    yield* checkBindingDivergence(GLOBAL_BINDING_SESSION, hostSnapshot, monitorBindings)
  }

  return divergences
})
