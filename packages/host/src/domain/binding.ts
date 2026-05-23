/**
 * Binding admission — signature primitive for `ToolRegistered` events (C3 /
 * PAIN `unsigned-binding-admission`).
 *
 * The admission rule (constraint-graph C3):
 *   - A `ToolRegistered` event carries an Ed25519 signature over the canonical
 *     JSON of the binding fact (toolId + description + inputSchema + roles).
 *   - Missing signature → `reason: 'sig-missing'`.
 *   - Present-but-invalid signature → `reason: 'sig-invalid'`.
 *
 * Ed25519 verify reuses `domain/ceremony.ts` — same primitive that already
 * guards the Tier-1 amendment quorum (L0.5). One signing kit for both
 * cold-tier (kernel rotation) and warm-tier (binding admission) — the C3+C7+L0.5
 * collapse in `project_constraint_graph_living_substrate.md`.
 *
 * Pure domain — no Effect services, no I/O, no Clock. The supervisor and the
 * projection both call `verifyBindingSignature` against the same canonicalized
 * payload, so admission and exclusion agree by construction.
 */
import { createHash, createPublicKey, sign } from 'node:crypto'
import { Effect } from 'effect'
import { verifySignature } from './ceremony.ts'

// The signed-over surface. `signature`/`signerPublicKey` are NOT part of the
// canonical input — they wrap it. Anything else in the payload is irrelevant
// to admission (and future fields are forward-compatible only if they're
// included in canonicalization explicitly).
export interface BindingFact {
  readonly description: string
  readonly inputSchema: unknown
  readonly roles: readonly string[]
  readonly toolId: string
}

// Recursive canonical JSON: every nested object's keys are sorted, no
// whitespace. Without recursion, signer/verifier agree only by accident of
// insertion order — a downstream JSON re-serializer that reorders nested
// keys of `inputSchema` would make a legitimately-signed binding verify
// as `sig-invalid`.
//
// (`canonicalJson` in `ports/driven/EventStore.ts` already implements this,
// but `domain/` does not depend on `ports/` per L2.14 — duplicating the
// six-line primitive is the cheaper choice.)
const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const sorted = Object.keys(obj).toSorted()
  return `{${sorted.map(k => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`
}

const canonicalize = (fact: BindingFact): string =>
  canonicalJson({
    description: fact.description,
    inputSchema: fact.inputSchema,
    roles: [...fact.roles],
    toolId: fact.toolId,
  })

export const bindingContentHash = (fact: BindingFact): string =>
  createHash('sha256').update(canonicalize(fact)).digest('hex')

export interface SignedBinding {
  readonly signature: string
  readonly signerPublicKey: string
}

/**
 * Sign a binding fact with the given Ed25519 private key (PEM). Returns the
 * signature (hex) plus the public key (PEM) that pairs with it — both meant
 * to be attached to a `ToolRegistered` payload by the admitting actor.
 *
 * Effect-wrapped so the test harness composes naturally with the Effect
 * runtime; the body is pure node:crypto.
 */
export const signBinding = (fact: BindingFact, privateKeyPem: string): Effect.Effect<SignedBinding> =>
  Effect.sync(() => {
    const hash = bindingContentHash(fact)
    const sig = sign(null, Buffer.from(hash, 'utf8'), privateKeyPem)
    return {
      signature: sig.toString('hex'),
      // Derive the public key from the private key so the caller can attach
      // a self-describing payload without juggling two halves.
      signerPublicKey: derivePublicKey(privateKeyPem),
    }
  })

// Ed25519 PEM keys carry the public key inside the private key encoding —
// node:crypto exposes the matching SPKI via `createPublicKey(privPem)`.
const derivePublicKey = (privateKeyPem: string): string =>
  createPublicKey(privateKeyPem).export({ format: 'pem', type: 'spki' }).toString()

export type AdmissionReason = 'sig-missing' | 'sig-invalid'

export type AdmissionResult = { readonly valid: true } | { readonly reason: AdmissionReason; readonly valid: false }

/**
 * Verify the Ed25519 signature on a (decoded) `ToolRegistered` payload.
 * Returns the admission verdict synchronously over the Effect channel — same
 * shape as `verifySignature` in ceremony.ts.
 */
export const verifyBindingSignature = (input: {
  readonly description: string
  readonly inputSchema: unknown
  readonly roles: readonly string[]
  readonly signature?: string | undefined
  readonly signerPublicKey?: string | undefined
  readonly toolId: string
}): Effect.Effect<AdmissionResult> =>
  Effect.gen(function* () {
    if (input.signature === undefined || input.signerPublicKey === undefined) {
      return { reason: 'sig-missing', valid: false } as const
    }
    const hash = bindingContentHash({
      description: input.description,
      inputSchema: input.inputSchema,
      roles: input.roles,
      toolId: input.toolId,
    })
    const ok = yield* verifySignature(hash, input.signature, input.signerPublicKey)
    return ok ? ({ valid: true } as const) : ({ reason: 'sig-invalid', valid: false } as const)
  })
