/**
 * EventSourcedToolRegistry — Phase 18 live-tier seed (PAIN `living-system-single-deploy`).
 *
 * The substrate's tool registry as a *projection* over the EventStore. Every call
 * to `listTools` / `get` reads the current set of `ToolRegistered` events on top of
 * the seed entries. EventStore is truth; the bound `ToolRegistry` service is derived.
 *
 * This is the smallest possible binding-projection: no caching, no incremental
 * folding, no supervisor — only what the RED acceptance test in
 * `tests/integration/living-substrate.integration.test.ts` actually forces into
 * being. Heavier mechanisms (snapshotting, warm-tier hot-swap, retraction via
 * `BindingRevoked`) emerge later, only if a future test demands them.
 */
import { Effect, Layer, Schema } from 'effect'
import { EventKind, ToolRegisteredPayload } from '../../domain/events.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { ToolNotFound, ToolRegistry, type ToolDescriptor } from '../../ports/driven/ToolRegistry.ts'
import type { ToolEntry } from './helpers/toolsYaml.ts'

const projectedEntries = (seed: readonly ToolEntry[]): Effect.Effect<readonly ToolEntry[], never, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const events = yield* store.query({ kind: [EventKind.ToolRegistered] }).pipe(Effect.orDie)
    // Last-writer-wins by toolId — multiple ToolRegistered events for the same id
    // collapse to the most recent payload (events are appended in order).
    const merged = new Map<string, ToolEntry>(seed.map(e => [e.name, e]))
    for (const event of events) {
      const payload = yield* Schema.decodeUnknownEffect(ToolRegisteredPayload)(event.payload).pipe(Effect.orDie)
      merged.set(payload.toolId, {
        description: payload.description,
        inputSchema: payload.inputSchema,
        name: payload.toolId,
        roles: payload.roles,
      })
    }
    return Array.from(merged.values())
  })

const toDescriptor = (e: ToolEntry): ToolDescriptor => ({
  description: e.description,
  inputSchema: e.inputSchema,
  name: e.name,
})

export const EventSourcedToolRegistry = {
  layer: (seed: readonly ToolEntry[]) =>
    Layer.effect(
      ToolRegistry,
      Effect.gen(function* () {
        // Capture the EventStore once at layer-construction time; each call below
        // reads the latest projection.
        const store = yield* EventStore
        const read = projectedEntries(seed).pipe(Effect.provideService(EventStore, store))
        return ToolRegistry.of({
          get: name =>
            Effect.gen(function* () {
              const entries = yield* read
              const entry = entries.find(e => e.name === name)
              if (entry === undefined) {
                return yield* new ToolNotFound({ name })
              }
              return toDescriptor(entry)
            }),
          listTools: role =>
            Effect.gen(function* () {
              const entries = yield* read
              return entries.filter(e => e.roles.length === 0 || e.roles.includes(role)).map(toDescriptor)
            }),
        })
      }),
    ),
}
