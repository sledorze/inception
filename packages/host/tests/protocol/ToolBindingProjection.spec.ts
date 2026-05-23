/**
 * Protocol contract test for the `ToolBindingProjection` driven port.
 * Parametrised over the two shipped adapters — Liskov substitution proven by
 * test, not intent (§2.13).
 *
 * Contract:
 *   - `read` yields a `readonly ToolEntry[]`;
 *   - the result is observable from within the Effect context (no I/O leakage);
 *   - calling `read` twice returns equivalent shapes (deterministic per call).
 *
 * The event-sourced adapter has its full live-tier behaviour exercised in
 * `tests/integration/living-substrate.integration.test.ts`; here we only assert
 * the protocol surface.
 */
import { Effect, Layer, ManagedRuntime } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { EventSourcedToolBindingProjection } from '../../src/adapters/driven/EventSourcedToolBindingProjection.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { StaticToolBindingProjection } from '../../src/adapters/driven/StaticToolBindingProjection.ts'
import type { ToolEntry } from '../../src/domain/toolEntry.ts'
import { ToolBindingProjection } from '../../src/ports/driven/ToolBindingProjection.ts'

const SEED: readonly ToolEntry[] = [
  { description: 'A', inputSchema: {}, name: 'tool-a', roles: ['Implementer'] },
  { description: 'B', inputSchema: {}, name: 'tool-b', roles: [] },
]

const runContract = (name: string, makeRuntime: () => ManagedRuntime.ManagedRuntime<ToolBindingProjection, never>) => {
  describe(name, () => {
    it('read returns an array containing the seed entries', async () => {
      const rt = makeRuntime()
      try {
        const entries = await rt.runPromise(
          Effect.gen(function* () {
            const projection = yield* ToolBindingProjection
            return yield* projection.read
          }),
        )
        expect(Array.isArray(entries)).toBeTruthy()
        const names = entries.map(e => e.name).toSorted()
        expect(names).toEqual(['tool-a', 'tool-b'])
      } finally {
        await rt.dispose()
      }
    })

    it('read is idempotent across successive calls (same seed, no events appended)', async () => {
      const rt = makeRuntime()
      try {
        const [first, second] = await rt.runPromise(
          Effect.gen(function* () {
            const projection = yield* ToolBindingProjection
            const a = yield* projection.read
            const b = yield* projection.read
            return [a, b] as const
          }),
        )
        expect(first.map(e => e.name).toSorted()).toEqual(second.map(e => e.name).toSorted())
      } finally {
        await rt.dispose()
      }
    })
  })
}

runContract('StaticToolBindingProjection', () => ManagedRuntime.make(StaticToolBindingProjection.layer(SEED)))

runContract('EventSourcedToolBindingProjection (no events)', () =>
  ManagedRuntime.make(EventSourcedToolBindingProjection.layer(SEED).pipe(Layer.provide(InMemoryEventStore.layer))),
)
