/**
 * Living substrate — seed RED test (TODO 18.0, PAIN `living-system-single-deploy`).
 *
 * The substrate must let a tool registered *via the EventStore* become visible to a
 * fresh `listTools` call inside the same process — no restart, no `bind.ts` re-entry.
 * Today the `InMemoryToolRegistry` is frozen at boot, so this test must FAIL until
 * a binding projection / supervised sub-Layer rebuild exists (see PAIN body).
 *
 * Scope (per TODO 18.0):
 *   - Live-tier binding propagation only (tool registry).
 *   - No WASM / code loading: the new tool's "code" is just its descriptor.
 *   - No adapter hot-swap (warm tier) — that is 18.2+.
 *
 * Closure: this test going green is the closure criterion for the PAIN item.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { EventSourcedToolRegistry } from '../../src/adapters/driven/EventSourcedToolRegistry.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { ToolNotFound, ToolRegistry } from '../../src/ports/driven/ToolRegistry.ts'

const SEED_TOOL = {
  description: 'Seed tool present at boot.',
  inputSchema: { kind: 'seed' },
  name: 'seed-tool',
  roles: ['Implementer'],
} as const

// A seed tool restricted to a role the test never queries with — proves the
// role filter is load-bearing (kills filter-removal mutants).
const REVIEWER_ONLY_TOOL = {
  description: 'Seed tool only visible to Reviewers.',
  inputSchema: {},
  name: 'reviewer-only',
  roles: ['Reviewer'],
} as const

const ECHO_V2_PAYLOAD = {
  description: 'Echo, registered at runtime via EventStore.',
  inputSchema: { type: 'object' },
  roles: ['Implementer'],
  toolId: 'echo-v2',
} as const

const appendToolRegistered = (payload: typeof ECHO_V2_PAYLOAD, suffix = '') =>
  Effect.gen(function* () {
    const store = yield* EventStore
    yield* store.append({
      actor: 'host',
      correlationId: `living-substrate-test${suffix}`,
      kind: EventKind.ToolRegistered,
      occurredAt: '2026-05-23T00:00:00.000Z',
      payload,
      schemaV: 1,
      sessionId: `living-substrate-test${suffix}`,
      storyRef: 'PAIN/living-system-single-deploy',
      tenantId: 'default',
    })
  })

const testLayer = EventSourcedToolRegistry.layer([SEED_TOOL, REVIEWER_ONLY_TOOL]).pipe(
  Layer.provideMerge(InMemoryEventStore.layer),
)

describe('living substrate — runtime-evolving bindings (PAIN living-system-single-deploy)', () => {
  it.effect('a tool registered via EventStore is visible to a fresh listTools call without process restart', () =>
    Effect.gen(function* () {
      const registry = yield* ToolRegistry

      // Sanity: only the Implementer-scoped seed is visible; reviewer-only is filtered out.
      const before = yield* registry.listTools('Implementer')
      expect(before.map(t => t.name)).toEqual(['seed-tool'])

      // Append a binding fact — the EventStore is the single source of truth.
      yield* appendToolRegistered(ECHO_V2_PAYLOAD)

      // Without restarting the process, listTools reflects the new binding.
      const after = yield* registry.listTools('Implementer')
      expect(after.map(t => t.name).toSorted()).toEqual(['echo-v2', 'seed-tool'])

      // The projected descriptor preserves the event payload's fields.
      const echoDesc = after.find(t => t.name === 'echo-v2')
      expect(echoDesc?.description).toBe(ECHO_V2_PAYLOAD.description)
      expect(echoDesc?.inputSchema).toEqual(ECHO_V2_PAYLOAD.inputSchema)

      // get() resolves the runtime-registered tool by name.
      const gotEcho = yield* registry.get('echo-v2')
      expect(gotEcho.name).toBe('echo-v2')
      expect(gotEcho.description).toBe(ECHO_V2_PAYLOAD.description)

      // get() still resolves the seed tool.
      const gotSeed = yield* registry.get('seed-tool')
      expect(gotSeed.name).toBe('seed-tool')

      // get() on an unknown name yields ToolNotFound (kills 'always succeed' mutants).
      const missing = yield* Effect.flip(registry.get('nonexistent'))
      expect(missing).toBeInstanceOf(ToolNotFound)

      // Role filter is load-bearing: a Reviewer sees the reviewer-only seed but not
      // the Implementer-scoped echo-v2.
      const reviewerView = yield* registry.listTools('Reviewer')
      expect(reviewerView.map(t => t.name).toSorted()).toEqual(['reviewer-only'])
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
