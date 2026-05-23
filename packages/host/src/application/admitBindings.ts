/**
 * admitBindings — supervisor scan that surfaces `ToolRegistered` events whose
 * signature fails admission, emitting a typed `BindingRejected` event per
 * offending binding (C3 / PAIN `unsigned-binding-admission`).
 *
 * Idempotent by `correlationId`: an offending `ToolRegistered` keeps the same
 * `correlationId` across replays, and we only emit a `BindingRejected` whose
 * `correlationId` field hasn't already been written. The supervisor can call
 * this on every cadence without spamming the trace.
 *
 * Symmetry with the projection: the projection silently excludes invalid
 * bindings (admission gate); this scan makes the rejection observable
 * (KPI = unsigned-binding admission = 0). Both call `verifyBindingSignature`
 * against the same canonical payload, so the two views never disagree.
 */
import { DateTime, Effect, Schema } from 'effect'
import { verifyBindingSignature } from '../domain/binding.ts'
import { BindingRejectedPayload, EventKind, ToolRegisteredPayload } from '../domain/events.ts'
import { bootstrapSessionId, makeCorrelationId } from '../domain/ids.ts'
import { CurrentTenantId } from '../domain/tracing.ts'
import { EventStore } from '../ports/driven/EventStore.ts'

export interface BindingAdmissionResult {
  readonly admitted: boolean
  readonly correlationId: string
  readonly reason?: 'sig-missing' | 'sig-invalid'
  readonly toolId: string
}

export const admitBindings = Effect.gen(function* () {
  const store = yield* EventStore
  const tenantId = yield* CurrentTenantId

  const candidates = yield* store.query({ kind: [EventKind.ToolRegistered] }).pipe(Effect.orDie)
  const alreadyRejected = yield* store.query({ kind: [EventKind.BindingRejected] }).pipe(Effect.orDie)
  const rejectedCorrelations = new Set(
    alreadyRejected.map(e => (e.payload as { correlationId?: string }).correlationId).filter((c): c is string => !!c),
  )

  const results: BindingAdmissionResult[] = []
  for (const event of candidates) {
    const payload = yield* Schema.decodeUnknownEffect(ToolRegisteredPayload)(event.payload).pipe(Effect.orDie)
    const verdict = yield* verifyBindingSignature(payload)

    if (verdict.valid) {
      results.push({ admitted: true, correlationId: event.correlationId, toolId: payload.toolId })
      continue
    }

    results.push({
      admitted: false,
      correlationId: event.correlationId,
      reason: verdict.reason,
      toolId: payload.toolId,
    })

    if (rejectedCorrelations.has(event.correlationId)) {
      continue // idempotent: don't emit a duplicate rejection event
    }

    const rejection = { correlationId: event.correlationId, reason: verdict.reason, toolId: payload.toolId }
    yield* Schema.decodeUnknownEffect(BindingRejectedPayload)(rejection).pipe(Effect.orDie)
    const now = DateTime.formatIso(yield* DateTime.now)
    yield* store
      .append({
        actor: 'supervisor',
        correlationId: makeCorrelationId(`binding-rejected-${event.correlationId}`),
        kind: EventKind.BindingRejected,
        occurredAt: now,
        payload: rejection,
        schemaV: 1,
        sessionId: bootstrapSessionId,
        storyRef: 'PAIN/unsigned-binding-admission',
        tenantId,
      })
      .pipe(Effect.orDie)
    rejectedCorrelations.add(event.correlationId)
  }

  return results as readonly BindingAdmissionResult[]
}).pipe(Effect.withSpan('Application.admitBindings'))
