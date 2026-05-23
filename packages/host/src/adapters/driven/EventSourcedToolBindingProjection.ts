/**
 * EventSourcedToolBindingProjection — merges a seed with the `ToolRegistered`
 * event stream on every read. Depends on the `EventStore` driven port; knows
 * nothing about the adapter that satisfies it (Liskov).
 *
 * Principles:
 *   - **Late binding** — the `read` Effect is re-resolved per call, so a fresh
 *     event becomes visible without a layer rebuild.
 *   - **Demeter** — collaborators (event payload schema, store query) are
 *     reached through their published surfaces only.
 *   - **No feature envy** — event-to-entry decoding lives here; role-scoping
 *     and lookup live in `helpers/makeToolRegistry`.
 *   - **Admission by signature** (C3 / PAIN `unsigned-binding-admission`) —
 *     a `ToolRegistered` event whose Ed25519 signature is missing or invalid
 *     is excluded from the projection. Same `verifyBindingSignature` primitive
 *     the supervisor uses to emit `BindingRejected`, so admission and exclusion
 *     never diverge. Seed entries bypass this gate (they are trusted by
 *     construction — they ship in the kernel/seed manifest).
 *
 * PERF: O(N) in the number of `ToolRegistered` events on every read.
 * Incremental folding / caching is deferred until a future test demands it.
 */
import { Effect, Layer, Schema } from 'effect'
import { verifyBindingSignature } from '../../domain/binding.ts'
import { EventKind, ToolRegisteredPayload } from '../../domain/events.ts'
import type { ToolEntry } from '../../domain/toolEntry.ts'
import { EventStore, type StoredEvent } from '../../ports/driven/EventStore.ts'
import { ToolBindingProjection } from '../../ports/driven/ToolBindingProjection.ts'

// Pure: decode a single `ToolRegistered` event payload into a `ToolEntry`,
// returning `null` if the payload is malformed OR the signature fails
// admission. Excluded events never reach the merge step.
//
// C3 — Malformed payloads are skipped rather than defect-aborting the read,
// so one corrupted historical event doesn't poison every `projection.read`.
const eventToEntryOrNull = (event: StoredEvent): Effect.Effect<ToolEntry | null> =>
  Schema.decodeUnknownEffect(ToolRegisteredPayload)(event.payload).pipe(
    Effect.flatMap(payload =>
      verifyBindingSignature(payload).pipe(
        Effect.map(verdict =>
          verdict.valid ?
            ({
              description: payload.description,
              inputSchema: payload.inputSchema,
              name: payload.toolId,
              roles: payload.roles,
            } satisfies ToolEntry)
          : null,
        ),
      ),
    ),
    Effect.orElseSucceed(() => null),
  )

// Pure: last-writer-wins fold by tool name. Events are append-ordered, so the
// final Map iteration order reflects the most recent payload per tool id.
const mergeSeedWithRegistered = (
  seed: readonly ToolEntry[],
  registered: readonly ToolEntry[],
): readonly ToolEntry[] => {
  const merged = new Map<string, ToolEntry>(seed.map(e => [e.name, e]))
  for (const entry of registered) {
    merged.set(entry.name, entry)
  }
  return Array.from(merged.values())
}

export const EventSourcedToolBindingProjection = {
  layer: (seed: readonly ToolEntry[]) =>
    Layer.effect(
      ToolBindingProjection,
      Effect.gen(function* () {
        // Capture the EventStore *service handle* (port abstraction) — any
        // adapter satisfying the port is acceptable.
        const store = yield* EventStore
        const read = Effect.gen(function* () {
          const events = yield* store.query({ kind: [EventKind.ToolRegistered] }).pipe(Effect.orDie)
          const decoded = yield* Effect.all(events.map(eventToEntryOrNull))
          const registered = decoded.filter((e): e is ToolEntry => e !== null)
          return mergeSeedWithRegistered(seed, registered)
        })
        return ToolBindingProjection.of({ read })
      }),
    ),
}
