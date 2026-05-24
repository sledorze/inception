/**
 * Integration test for the daemon's binding cross-check
 * (PAIN binding-divergence-monitor-comparison-inert).
 *
 * RED unless `runOneCycle` reads the Host's authoritative tool snapshot
 * from `ToolSnapshotPublished` events and compares it to its own
 * recomputation. Today's daemon does not call `checkBindingDivergence`;
 * once it does, this test asserts that a snapshot containing a tool
 * with no `ToolRegistered` event fires `BindingDivergence` reason=
 * `host-only`.
 */
import { Effect, Layer, Random } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { EventStoreObservabilityGateway } from '../../src/adapters/driving/EventStoreObservabilityGateway.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { runOneCycle } from '../../../monitor/src/daemon.ts'
import { FIXED_ISO } from '../helpers/testTime.ts'

// Per-test fresh layer (no `layer(...)` wrapper) so each test gets its own
// in-memory EventStore — otherwise the daemon's `latestSnapshot` would
// reach across tests and pick a stale snapshot from a sibling case.
const freshLayer = () => EventStoreObservabilityGateway.layer.pipe(Layer.provideMerge(InMemoryEventStore.layer))

describe('Monitor binding-divergence integration (PAIN binding-divergence-monitor-comparison-inert)', () => {
  it.effect('emits BindingDivergence reason=host-only for a snapshot tool with no ToolRegistered event', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const sessionId = yield* Random.nextUUIDv4

      yield* store.append({
        actor: 'host',
        correlationId: yield* Random.nextUUIDv4,
        kind: EventKind.ToolSnapshotPublished,
        occurredAt: FIXED_ISO,
        payload: {
          tools: [{ description: 'A', inputSchema: {}, name: 'toolHostOnly', roles: ['georges'] }],
        },
        schemaV: 1,
        sessionId,
        storyRef: 'supervision',
      })

      yield* runOneCycle

      const events = yield* store.query({})
      const div = events.find(e => e.kind === EventKind.BindingDivergence && e.actor === 'monitor')
      expect(div).toBeTruthy()
      const payload = div?.payload as { reason: string; toolId: string }
      expect(payload.reason).toBe('host-only')
      expect(payload.toolId).toBe('toolHostOnly')
    }).pipe(Effect.provide(freshLayer())),
  )

  it.effect('emits NO BindingDivergence when no ToolSnapshotPublished events exist', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* runOneCycle
      const events = yield* store.query({})
      expect(events.some(e => e.kind === EventKind.BindingDivergence)).toBeFalsy()
    }).pipe(Effect.provide(freshLayer())),
  )

  it.effect('emits NO BindingDivergence when snapshot matches ToolRegistered events', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const sessionId = yield* Random.nextUUIDv4
      const tool = { description: 'B', inputSchema: {}, name: 'toolMatched', roles: ['georges'] }

      yield* store.append({
        actor: 'host',
        correlationId: yield* Random.nextUUIDv4,
        kind: EventKind.ToolRegistered,
        occurredAt: '2026-01-01T00:00:00.000Z',
        payload: { description: 'B', inputSchema: {}, roles: ['georges'], toolId: 'toolMatched' },
        schemaV: 1,
        sessionId,
        storyRef: 'supervision',
      })
      yield* store.append({
        actor: 'host',
        correlationId: yield* Random.nextUUIDv4,
        kind: EventKind.ToolSnapshotPublished,
        occurredAt: '2026-01-01T00:01:00.000Z',
        payload: { tools: [tool] },
        schemaV: 1,
        sessionId,
        storyRef: 'supervision',
      })

      yield* runOneCycle
      const events = yield* store.query({})
      expect(events.some(e => e.kind === EventKind.BindingDivergence)).toBeFalsy()
    }).pipe(Effect.provide(freshLayer())),
  )
})
