/**
 * Publishes the Host's live tool-registry snapshot as a
 * `ToolSnapshotPublished` event (PAIN host-toolsnapshot-publisher-not-wired,
 * L3.7). Authoritative truth that the Monitor compares against its own
 * event-fold recomputation.
 *
 * Idempotency: the underlying EventStore content-hash dedup (§9) keeps
 * the event log clean — re-publishing an identical snapshot is a no-op.
 * Each non-trivial change to the registry produces a new content hash and
 * a fresh event.
 */
import { DateTime, Effect } from 'effect'
import { EventKind } from '../domain/events.ts'
import { makeCorrelationId, makeSessionId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { ToolRegistry } from '../ports/driven/ToolRegistry.ts'

const SNAPSHOT_SESSION = makeSessionId('global')

export const publishToolSnapshot = Effect.gen(function* () {
  const registry = yield* ToolRegistry
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId
  const tools = yield* registry.snapshot

  yield* store
    .append({
      actor: 'host',
      // Deterministic per tenant — content-hash dedup handles same-snapshot
      // re-emissions; cross-tenant collisions are impossible because the
      // event's sessionId, tenantId, and storyRef are all in the content hash.
      correlationId: makeCorrelationId(`tool-snapshot-${tenantId}`),
      kind: EventKind.ToolSnapshotPublished,
      occurredAt: DateTime.formatIso(yield* DateTime.now),
      payload: { tools },
      schemaV: 1,
      sessionId: SNAPSHOT_SESSION,
      storyRef: 'supervision',
      tenantId,
    })
    .pipe(Effect.orDie)
}).pipe(Effect.withSpan('publishToolSnapshot'))
