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
import { signBinding } from '../../src/domain/binding.ts'
import { generateKeypair } from '../../src/domain/ceremony.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { ToolEntry } from '../../src/domain/toolEntry.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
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

// ─── Admission contract (event-sourced only) ──────────────────────────────
// The signed-binding admission gate is event-store-backed by construction —
// `StaticToolBindingProjection` has no event-stream surface to gate on, so the
// admission contract applies only to adapters that read `ToolRegistered`
// events. New event-sourced adapters must pass these cases or admission
// divergence ships (§2.13 + C3 / PAIN unsigned-binding-admission).
const SIGNED_PAYLOAD = {
  description: 'admission-contract',
  inputSchema: { kind: 'admission' },
  roles: ['Implementer'] as const,
  toolId: 'admission-contract-tool',
}

const runEventSourcedAdmissionContract = (
  name: string,
  makeLayer: (seed: readonly ToolEntry[]) => Layer.Layer<ToolBindingProjection, never, EventStore>,
) => {
  describe(`${name} — signed-binding admission`, () => {
    it('appends signed ToolRegistered → admitted; appends unsigned → excluded', async () => {
      const kp = generateKeypair('claude')
      const rt = ManagedRuntime.make(makeLayer([]).pipe(Layer.provideMerge(InMemoryEventStore.layer)))
      try {
        const entries = await rt.runPromise(
          Effect.gen(function* () {
            const store = yield* EventStore
            const signed = yield* signBinding(SIGNED_PAYLOAD, kp.privateKeyPem)
            // Append a signed binding.
            yield* store.append({
              actor: 'host',
              correlationId: 'contract-signed',
              kind: EventKind.ToolRegistered,
              occurredAt: '2026-05-23T00:00:00.000Z',
              payload: {
                ...SIGNED_PAYLOAD,
                signature: signed.signature,
                signerPublicKey: signed.signerPublicKey,
              },
              schemaV: 1,
              sessionId: 'contract-signed',
              storyRef: 'admission-contract',
              tenantId: 'default',
            })
            // And an unsigned one.
            yield* store.append({
              actor: 'host',
              correlationId: 'contract-unsigned',
              kind: EventKind.ToolRegistered,
              occurredAt: '2026-05-23T00:00:00.000Z',
              payload: { ...SIGNED_PAYLOAD, toolId: 'unsigned-contract-tool' },
              schemaV: 1,
              sessionId: 'contract-unsigned',
              storyRef: 'admission-contract',
              tenantId: 'default',
            })
            const projection = yield* ToolBindingProjection
            return yield* projection.read
          }),
        )
        const names = entries.map(e => e.name)
        expect(names).toContain('admission-contract-tool')
        expect(names).not.toContain('unsigned-contract-tool')
      } finally {
        await rt.dispose()
      }
    })
  })
}

runEventSourcedAdmissionContract('EventSourcedToolBindingProjection', seed =>
  EventSourcedToolBindingProjection.layer(seed),
)
