/**
 * Protocol contract for the `HostStepRegistry` port.
 *
 * Parametrised over bound adapters — currently `InMemoryHostStepRegistry`
 * only (the registry has no production adapter; `bind.ts` instantiates the
 * in-memory shape with the meta-loop bindings).
 *
 * Contract:
 *   - `resolve(key)` returns the bound `Effect` when `key` is registered.
 *   - `resolve(key)` returns `undefined` when `key` is not registered.
 *   - The returned `Effect` is the SAME reference passed at registry build
 *     time (no wrapping / re-creation).
 */
import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { HostStepError, HostStepRegistry } from '../../src/ports/driven/HostStepRegistry.ts'

const passEffect: Effect.Effect<void, HostStepError> = Effect.void
const failEffect: Effect.Effect<void, HostStepError> = Effect.fail(
  new HostStepError({ detail: 'fixture-fail', key: 'host:fixture' }),
)

const bindings = { 'host:fail': failEffect, 'host:pass': passEffect }

describe('HostStepRegistry protocol contract', () => {
  describe('InMemoryHostStepRegistry', () => {
    it.effect('resolve returns the registered Effect', () =>
      Effect.gen(function* () {
        const registry = yield* HostStepRegistry
        const found = registry.resolve('host:pass')
        expect(found).toBe(passEffect)
      }).pipe(Effect.provide(InMemoryHostStepRegistry.layer(bindings))),
    )

    it.effect('resolve returns undefined for unregistered keys', () =>
      Effect.gen(function* () {
        const registry = yield* HostStepRegistry
        expect(registry.resolve('host:not-here')).toBeUndefined()
      }).pipe(Effect.provide(InMemoryHostStepRegistry.layer(bindings))),
    )

    it.effect('resolved Effect, when run, yields the expected outcome', () =>
      Effect.gen(function* () {
        const registry = yield* HostStepRegistry
        const result = yield* (registry.resolve('host:fail') as Effect.Effect<void, HostStepError>).pipe(Effect.exit)
        expect(result._tag).toBe('Failure')
      }).pipe(Effect.provide(InMemoryHostStepRegistry.layer(bindings))),
    )
  })
})
