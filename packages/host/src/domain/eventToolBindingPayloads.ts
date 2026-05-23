/**
 * Tool-binding event payload schemas (extracted from `events.ts` to stay
 * under the P85 modularity ratchet). Covers the live-tier binding lifecycle:
 *
 *   - `ToolRegisteredPayload` — Phase 18 living-substrate binding fact.
 *   - `BindingRejectedPayload` — C3 supervisor rejection (sig missing/invalid).
 *   - `ToolSnapshotPublishedPayload` — L3.7 Host authoritative snapshot.
 *   - `BindingDivergencePayload` — L3.7 Monitor disagreement event.
 *
 * Re-exported from `events.ts` for back-compat; new call sites may import
 * directly from this module.
 */
import { Schema } from 'effect'

// Phase 18 — Living substrate. Binding fact: as of this event, the tool with
// id `toolId` is registered with the given descriptor. EventStore is truth;
// the bound ToolRegistry is derived via projection (see EventSourcedToolRegistry).
// C3: `signature`/`signerPublicKey` are optional in the schema (legacy decode)
// but missing/invalid sig → `BindingRejected` + excluded from the projection.
// Canonical signed surface = toolId+description+inputSchema+roles (see domain/binding.ts).
export const ToolRegisteredPayload = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Unknown,
  roles: Schema.Array(Schema.String),
  signature: Schema.optional(Schema.String),
  signerPublicKey: Schema.optional(Schema.String),
  toolId: Schema.String,
})

// C3 — supervisor's rejection event. `correlationId` references the original
// `ToolRegistered` so admission scans stay idempotent.
export const BindingRejectedPayload = Schema.Struct({
  correlationId: Schema.String,
  reason: Schema.Literals(['sig-missing', 'sig-invalid']),
  toolId: Schema.String,
})

// L3.7 — Host snapshot of its live tool registry. Authoritative for the
// Monitor's binding-divergence check. `tools` is the full ToolEntry list
// (yaml seed + promoted capabilities) at emission time.
export const ToolSnapshotPublishedPayload = Schema.Struct({
  tools: Schema.Array(
    Schema.Struct({
      description: Schema.String,
      inputSchema: Schema.Unknown,
      name: Schema.String,
      roles: Schema.Array(Schema.String),
    }),
  ),
})

// L3.7 — emitted when the Monitor's independently-recomputed binding set
// disagrees with the Host's ToolBindingProjection. Escalates to External
// Witness review (§6, L3.10). `reason` discriminates the three divergence
// modes so consumers (and the Witness ceremony) can act without re-deriving
// from the boolean arrays.
export const BindingDivergencePayload = Schema.Struct({
  hostFingerprint: Schema.NullOr(Schema.String),
  monitorFingerprint: Schema.NullOr(Schema.String),
  reason: Schema.Literals(['host-only', 'monitor-only', 'descriptor-mismatch']),
  toolId: Schema.String,
})
