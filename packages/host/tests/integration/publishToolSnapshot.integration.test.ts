/**
 * Acceptance test for PAIN `host-toolsnapshot-publisher-not-wired`.
 *
 * Running `publishToolSnapshot` against a composed Host registry produces a
 * `ToolSnapshotPublished` event whose `tools` payload contains every
 * ToolEntry from the underlying registry (including roles and inputSchema).
 * Idempotency: a second run with an unchanged registry adds no new event
 * (EventStore content-hash dedup, §9).
 */
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryToolRegistry } from '../../src/adapters/driven/InMemoryToolRegistry.ts'
import { publishToolSnapshot } from '../../src/application/publishToolSnapshot.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { ToolEntry } from '../../src/domain/toolEntry.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const SEED: readonly ToolEntry[] = [
  { description: 'first', inputSchema: { type: 'object' }, name: 'tool-a', roles: ['georges'] },
  { description: 'second', inputSchema: {}, name: 'tool-b', roles: [] },
]

const baseLayer = (entries: readonly ToolEntry[]) =>
  Layer.mergeAll(InMemoryToolRegistry.layer(entries), InMemoryEventStore.layer)

describe('publishToolSnapshot — Host emits ToolSnapshotPublished (PAIN host-toolsnapshot-publisher-not-wired)', () => {
  it.effect('appends a ToolSnapshotPublished event carrying the full ToolEntry list', () =>
    Effect.gen(function* () {
      yield* publishToolSnapshot
      const store = yield* EventStore
      const events = yield* store.query({})
      const snap = events.find(e => e.kind === EventKind.ToolSnapshotPublished && e.actor === 'host')
      expect(snap).toBeTruthy()
      const payload = snap?.payload as { tools: ReadonlyArray<{ name: string; roles: readonly string[] }> }
      const names = payload.tools.map(t => t.name).toSorted()
      expect(names).toEqual(['tool-a', 'tool-b'])
      const toolA = payload.tools.find(t => t.name === 'tool-a')
      expect(toolA?.roles).toEqual(['georges'])
    }).pipe(Effect.provide(baseLayer(SEED))),
  )

  it.effect('second invocation with the same registry adds NO new event (content-hash dedup)', () =>
    Effect.gen(function* () {
      yield* publishToolSnapshot
      const store = yield* EventStore
      const beforeSecond = (yield* store.query({})).filter(e => e.kind === EventKind.ToolSnapshotPublished).length
      yield* publishToolSnapshot
      const afterSecond = (yield* store.query({})).filter(e => e.kind === EventKind.ToolSnapshotPublished).length
      expect(afterSecond).toBe(beforeSecond)
    }).pipe(Effect.provide(baseLayer(SEED))),
  )
})
