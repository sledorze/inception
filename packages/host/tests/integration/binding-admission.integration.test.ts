/**
 * C3 — unsigned-binding admission (PAIN `unsigned-binding-admission`).
 *
 * Forced observable from `project_constraint_graph_living_substrate` (C3):
 *   Append `ToolRegistered{hash, sig:invalid}`; supervisor refuses; emit
 *   `BindingRejected{reason:sig}`.
 * KPI moved: unsigned-binding admission rate = 0.
 *
 * Acceptance shape:
 *   1. A `ToolRegistered` event with NO signature is appended. After running
 *      `admitBindings`, a `BindingRejected{reason:'sig-missing'}` event is
 *      present in the store, and the projection does NOT contain that tool.
 *   2. A `ToolRegistered` event with an INVALID signature (wrong key / tamper)
 *      yields `BindingRejected{reason:'sig-invalid'}`; projection excludes it.
 *   3. A `ToolRegistered` event with a VALID Ed25519 signature is admitted —
 *      the projection contains the tool; no `BindingRejected` is emitted for
 *      that correlationId.
 *   4. `admitBindings` is idempotent — running it twice does not duplicate
 *      `BindingRejected` events for the same `correlationId`.
 *
 * This test FAILS on `main` (pre-fix) because:
 *   - `BindingRejected` event kind does not exist (schema gap), and
 *   - the projection admits unsigned `ToolRegistered` events unconditionally.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { EventSourcedToolBindingProjection } from '../../src/adapters/driven/EventSourcedToolBindingProjection.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { admitBindings } from '../../src/application/admitBindings.ts'
import { signBinding } from '../../src/domain/binding.ts'
import { generateKeypair } from '../../src/domain/ceremony.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { ToolBindingProjection } from '../../src/ports/driven/ToolBindingProjection.ts'

const BASE_PAYLOAD = {
  description: 'Echo bound at runtime.',
  inputSchema: { type: 'object' as const },
  roles: ['Implementer'] as const,
  toolId: 'echo-binding-test',
}

const appendToolRegistered = (payload: Record<string, unknown>, correlationId: string) =>
  Effect.gen(function* () {
    const store = yield* EventStore
    yield* store.append({
      actor: 'host',
      correlationId,
      kind: EventKind.ToolRegistered,
      occurredAt: '2026-05-23T00:00:00.000Z',
      payload,
      schemaV: 1,
      sessionId: `binding-admission-${correlationId}`,
      storyRef: 'PAIN/unsigned-binding-admission',
      tenantId: 'default',
    })
  })

const testLayer = EventSourcedToolBindingProjection.layer([]).pipe(Layer.provideMerge(InMemoryEventStore.layer))

describe('C3 — unsigned-binding admission (PAIN unsigned-binding-admission)', () => {
  it.effect('unsigned ToolRegistered → BindingRejected{sig-missing}; projection excludes it', () =>
    Effect.gen(function* () {
      yield* appendToolRegistered({ ...BASE_PAYLOAD, toolId: 'unsigned-tool' }, 'corr-unsigned')

      const results = yield* admitBindings
      const rejected = results.filter(r => r.admitted === false)
      expect(rejected.map(r => r.correlationId)).toContain('corr-unsigned')
      expect(rejected.find(r => r.correlationId === 'corr-unsigned')?.reason).toBe('sig-missing')

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.BindingRejected] })
      expect(events.length).toBeGreaterThanOrEqual(1)
      const ourReject = events.find(e => (e.payload as { correlationId?: string }).correlationId === 'corr-unsigned')
      if (ourReject === undefined) {
        throw new Error('expected a BindingRejected event for corr-unsigned')
      }
      expect(ourReject.actor).toBe('supervisor')
      expect((ourReject.payload as { reason: string }).reason).toBe('sig-missing')

      const projection = yield* ToolBindingProjection
      const entries = yield* projection.read
      expect(entries.map(e => e.name)).not.toContain('unsigned-tool')
    }).pipe(Effect.provide(testLayer)),
  )

  it.effect('invalid signature → BindingRejected{sig-invalid}; projection excludes it', () =>
    Effect.gen(function* () {
      const kp = generateKeypair('claude')
      const tampered = { ...BASE_PAYLOAD, toolId: 'tampered-tool' }
      const signed = yield* signBinding(tampered, kp.privateKeyPem)
      // Tamper the signature (flip last hex nibble).
      const lastChar = signed.signature.at(-1) ?? '0'
      const flipped = lastChar === 'f' ? 'e' : 'f'
      const badSig = signed.signature.slice(0, -1) + flipped
      yield* appendToolRegistered(
        { ...tampered, signature: badSig, signerPublicKey: signed.signerPublicKey },
        'corr-tampered',
      )

      const results = yield* admitBindings
      const ours = results.find(r => r.correlationId === 'corr-tampered')
      expect(ours?.admitted).toBe(false)
      expect(ours?.reason).toBe('sig-invalid')

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.BindingRejected] })
      const ourReject = events.find(e => (e.payload as { correlationId?: string }).correlationId === 'corr-tampered')
      if (ourReject === undefined) {
        throw new Error('expected a BindingRejected event for corr-tampered')
      }
      expect((ourReject.payload as { reason: string }).reason).toBe('sig-invalid')

      const projection = yield* ToolBindingProjection
      const entries = yield* projection.read
      expect(entries.map(e => e.name)).not.toContain('tampered-tool')
    }).pipe(Effect.provide(testLayer)),
  )

  it.effect('valid signature → admitted; no rejection emitted', () =>
    Effect.gen(function* () {
      const kp = generateKeypair('claude')
      const signed = yield* signBinding(BASE_PAYLOAD, kp.privateKeyPem)
      yield* appendToolRegistered(
        { ...BASE_PAYLOAD, signature: signed.signature, signerPublicKey: signed.signerPublicKey },
        'corr-valid',
      )

      const results = yield* admitBindings
      const ours = results.find(r => r.correlationId === 'corr-valid')
      expect(ours?.admitted).toBe(true)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.BindingRejected] })
      const ourReject = events.find(e => (e.payload as { correlationId?: string }).correlationId === 'corr-valid')
      expect(ourReject).toBeUndefined()

      const projection = yield* ToolBindingProjection
      const entries = yield* projection.read
      expect(entries.map(e => e.name)).toContain(BASE_PAYLOAD.toolId)
    }).pipe(Effect.provide(testLayer)),
  )

  it.effect('admitBindings is idempotent — does not duplicate BindingRejected on second run', () =>
    Effect.gen(function* () {
      yield* appendToolRegistered({ ...BASE_PAYLOAD, toolId: 'idem-tool' }, 'corr-idem')

      yield* admitBindings
      yield* admitBindings

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.BindingRejected] })
      const ours = events.filter(e => (e.payload as { correlationId?: string }).correlationId === 'corr-idem')
      expect(ours.length).toBe(1)
    }).pipe(Effect.provide(testLayer)),
  )
})
