/**
 * Living substrate — acceptance test (TODO 18.0, PAIN `living-system-single-deploy`).
 *
 * The substrate must let a tool registered *via the EventStore* become visible to a
 * fresh `listTools` call inside the same process — no restart, no `bind.ts` re-entry.
 *
 * Composition is explicit (composition-root discipline): the registry depends on a
 * `ToolBindingProjection` service; the event-sourced projection depends on
 * `EventStore`. Late binding holds — each registry call re-reads the projection.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { EventSourcedToolBindingProjection } from '../../src/adapters/driven/EventSourcedToolBindingProjection.ts'
import { ProjectedToolRegistry } from '../../src/adapters/driven/ProjectedToolRegistry.ts'
import { signBinding } from '../../src/domain/binding.ts'
import { generateKeypair } from '../../src/domain/ceremony.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import type { ToolEntry } from '../../src/domain/toolEntry.ts'
import { ToolNotFound, ToolRegistry } from '../../src/ports/driven/ToolRegistry.ts'

// Implementer-scoped seed.
const SEED_TOOL: ToolEntry = {
  description: 'Seed tool present at boot.',
  inputSchema: { kind: 'seed' },
  name: 'seed-tool',
  roles: ['Implementer'],
}

// Universal seed (empty `roles`) — visible to every role. Forces the role filter's
// `roles.length === 0` short-circuit to remain load-bearing.
const UNIVERSAL_TOOL: ToolEntry = {
  description: 'Seed tool visible to every role.',
  inputSchema: {},
  name: 'universal-tool',
  roles: [],
}

// Reviewer-scoped seed — proves the negative filter case (Implementer must NOT see).
const REVIEWER_ONLY_TOOL: ToolEntry = {
  description: 'Seed tool only visible to Reviewers.',
  inputSchema: {},
  name: 'reviewer-only',
  roles: ['Reviewer'],
}

const ECHO_V2_PAYLOAD = {
  description: 'Echo, registered at runtime via EventStore.',
  inputSchema: { type: 'object' },
  roles: ['Implementer'],
  toolId: 'echo-v2',
} as const

// C3 (PAIN `unsigned-binding-admission`): bindings appended via the event store
// must be signed or they're rejected by `EventSourcedToolBindingProjection`.
// A single test-scoped keypair is enough — admission only checks the signature,
// not the signer identity (kernel directory is a later phase).
const SIGNING_KEYPAIR = generateKeypair('claude')

const appendToolRegistered = (payload: typeof ECHO_V2_PAYLOAD, suffix = '') =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const signed = yield* signBinding(payload, SIGNING_KEYPAIR.privateKeyPem)
    yield* store.append({
      actor: 'host',
      correlationId: `living-substrate-test${suffix}`,
      kind: EventKind.ToolRegistered,
      occurredAt: '2026-05-23T00:00:00.000Z',
      payload: { ...payload, signature: signed.signature, signerPublicKey: signed.signerPublicKey },
      schemaV: 1,
      sessionId: `living-substrate-test${suffix}`,
      storyRef: 'PAIN/living-system-single-deploy',
      tenantId: 'default',
    })
  })

// Append an unrelated event so the projection's `kind: [ToolRegistered]` filter
// is load-bearing — kills Stryker mutants that drop the kind narrowing.
const appendUnrelatedEvent = Effect.gen(function* () {
  const store = yield* EventStore
  yield* store.append({
    actor: 'host',
    correlationId: 'unrelated',
    kind: EventKind.GoalCompleted,
    occurredAt: '2026-05-23T00:00:00.000Z',
    payload: { text: 'unrelated' },
    schemaV: 1,
    sessionId: 'unrelated',
    storyRef: 'living-substrate-noise',
    tenantId: 'default',
  })
})

// Composition root for the test — three layers, wired explicitly:
//   ToolRegistry  ← ProjectedToolRegistry
//                 ← EventSourcedToolBindingProjection (seed)
//                 ← InMemoryEventStore
const makeTestLayer = (seed: readonly ToolEntry[]) =>
  ProjectedToolRegistry.layer.pipe(
    Layer.provide(EventSourcedToolBindingProjection.layer(seed)),
    Layer.provideMerge(InMemoryEventStore.layer),
  )

const testLayer = makeTestLayer([SEED_TOOL, UNIVERSAL_TOOL, REVIEWER_ONLY_TOOL])

describe('living substrate — runtime-evolving bindings (PAIN living-system-single-deploy)', () => {
  it.effect('a tool registered via EventStore is visible to a fresh listTools call without process restart', () =>
    Effect.gen(function* () {
      const registry = yield* ToolRegistry

      // Sanity: Implementer sees its scoped seed + the universal seed.
      // Reviewer-only is filtered out.
      const before = yield* registry.listTools('Implementer')
      expect(before.map(t => t.name).toSorted()).toEqual(['seed-tool', 'universal-tool'])

      // Append an unrelated event first — the projection must ignore it.
      yield* appendUnrelatedEvent
      // Append the binding fact.
      yield* appendToolRegistered(ECHO_V2_PAYLOAD)

      // Without restarting the process, listTools reflects the new binding.
      const after = yield* registry.listTools('Implementer')
      expect(after.map(t => t.name).toSorted()).toEqual(['echo-v2', 'seed-tool', 'universal-tool'])

      // The projected descriptor preserves the event payload's fields.
      const echoDesc = after.find(t => t.name === 'echo-v2')
      expect(echoDesc?.description).toBe(ECHO_V2_PAYLOAD.description)
      expect(echoDesc?.inputSchema).toEqual(ECHO_V2_PAYLOAD.inputSchema)

      // `get()` resolves the runtime-registered tool by name.
      const gotEcho = yield* registry.get('echo-v2')
      expect(gotEcho.name).toBe('echo-v2')
      expect(gotEcho.description).toBe(ECHO_V2_PAYLOAD.description)

      // `get()` still resolves seed tools.
      const gotSeed = yield* registry.get('seed-tool')
      expect(gotSeed.name).toBe('seed-tool')

      // `get()` on an unknown name yields ToolNotFound.
      const missing = yield* Effect.flip(registry.get('nonexistent'))
      expect(missing).toBeInstanceOf(ToolNotFound)

      // Universal seed is visible to *every* role (load-bearing for the
      // `roles.length === 0` branch).
      const archView = yield* registry.listTools('Architect')
      expect(archView.map(t => t.name)).toContain('universal-tool')

      // Role filter is load-bearing in the other direction: a Reviewer sees the
      // Reviewer-scoped seed + universal, but not the Implementer-scoped echo-v2.
      const reviewerView = yield* registry.listTools('Reviewer')
      expect(reviewerView.map(t => t.name).toSorted()).toEqual(['reviewer-only', 'universal-tool'])
    }).pipe(Effect.provide(testLayer)),
  )

  it.effect(
    'a later ToolRegistered event for the same toolId overrides the earlier descriptor (last-writer-wins)',
    () =>
      Effect.gen(function* () {
        const registry = yield* ToolRegistry

        yield* appendToolRegistered(ECHO_V2_PAYLOAD, '-v1')
        yield* appendToolRegistered({ ...ECHO_V2_PAYLOAD, description: 'Echo v2.1 — updated at runtime.' }, '-v2')

        const desc = yield* registry.get('echo-v2')
        expect(desc.description).toBe('Echo v2.1 — updated at runtime.')
      }).pipe(Effect.provide(testLayer)),
  )
})
