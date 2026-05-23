/**
 * Unit tests for `domain/binding.ts` — admission signature primitive.
 *
 * Pinned contracts:
 *  - **Canonical JSON is recursive** — signing over a nested object then
 *    verifying against a payload whose nested keys are in a different
 *    insertion order must still verify. JSON.stringify of a hand-sorted
 *    top-level object is NOT enough; the recursion must reach into
 *    `inputSchema` (which is typed `unknown` and is usually a JSON Schema
 *    with arbitrary nesting).
 *
 *  - **Missing key parity** — a payload with no `signature` / no
 *    `signerPublicKey` returns the `sig-missing` reason, never throws.
 *
 *  - **Tamper detection** — bit-flipping the signature yields
 *    `sig-invalid`.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { signBinding, verifyBindingSignature } from '../../src/domain/binding.ts'
import { generateKeypair } from '../../src/domain/ceremony.ts'

describe('domain/binding — canonical JSON + signature verification', () => {
  it.effect('verifies a signature even when nested inputSchema keys are reordered (recursive canonicalization)', () =>
    Effect.gen(function* () {
      const kp = generateKeypair('claude')

      // Sign over a nested object whose keys are in NON-alphabetical order.
      const signed = yield* signBinding(
        {
          description: 'recursive-canonical-fact',
          inputSchema: { type: 'object', properties: { z: { kind: 'last' }, a: { kind: 'first' } }, required: ['z'] },
          roles: ['Implementer'],
          toolId: 'recursive-tool',
        },
        kp.privateKeyPem,
      )

      // Now verify against a payload whose inputSchema's keys are reordered.
      // If canonicalize doesn't recurse, the SHA-256 changes and verify fails.
      const verdict = yield* verifyBindingSignature({
        description: 'recursive-canonical-fact',
        inputSchema: { properties: { a: { kind: 'first' }, z: { kind: 'last' } }, required: ['z'], type: 'object' },
        roles: ['Implementer'],
        signature: signed.signature,
        signerPublicKey: signed.signerPublicKey,
        toolId: 'recursive-tool',
      })

      expect(verdict.valid).toBe(true)
    }),
  )

  it.effect('returns sig-missing when signature is absent', () =>
    Effect.gen(function* () {
      const verdict = yield* verifyBindingSignature({
        description: 'x',
        inputSchema: {},
        roles: [],
        toolId: 't',
      })
      expect(verdict.valid).toBe(false)
      if (verdict.valid === false) {
        expect(verdict.reason).toBe('sig-missing')
      }
    }),
  )

  it.effect('returns sig-invalid when signature is tampered', () =>
    Effect.gen(function* () {
      const kp = generateKeypair('claude')
      const signed = yield* signBinding({ description: 'x', inputSchema: {}, roles: [], toolId: 't' }, kp.privateKeyPem)
      const last = signed.signature.at(-1) ?? '0'
      const flipped = last === 'f' ? 'e' : 'f'
      const verdict = yield* verifyBindingSignature({
        description: 'x',
        inputSchema: {},
        roles: [],
        signature: signed.signature.slice(0, -1) + flipped,
        signerPublicKey: signed.signerPublicKey,
        toolId: 't',
      })
      expect(verdict.valid).toBe(false)
      if (verdict.valid === false) {
        expect(verdict.reason).toBe('sig-invalid')
      }
    }),
  )
})
