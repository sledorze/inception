/**
 * Protocol contract test for the LlmRouter driven port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 * Laws exercised: L2.14 (port contract).
 */
import { Effect, ManagedRuntime } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'
import { StaticLlmRouter } from '../../src/adapters/driven/StaticLlmRouter.ts'
import { LlmRouter } from '../../src/ports/driven/LlmRouter.ts'

function runContract(name: string, makeLayer: () => ManagedRuntime.ManagedRuntime<LlmRouter, never>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<LlmRouter, never>

    beforeAll(() => {
      rt = makeLayer()
    })

    afterAll(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, LlmRouter>) => rt.runPromise(effect)

    it('route returns a non-empty model string for role=georges', async () => {
      const result = await run(Effect.flatMap(LlmRouter, r => r.route({ role: 'georges' })))
      expect(result.model).toBeTypeOf('string')
      expect(result.model.length).toBeGreaterThan(0)
    })

    it('route returns a non-empty model string for role=alfred', async () => {
      const result = await run(Effect.flatMap(LlmRouter, r => r.route({ role: 'alfred' })))
      expect(result.model).toBeTypeOf('string')
      expect(result.model.length).toBeGreaterThan(0)
    })

    it('route returns a non-empty model string for role=claude', async () => {
      const result = await run(Effect.flatMap(LlmRouter, r => r.route({ role: 'claude' })))
      expect(result.model).toBeTypeOf('string')
      expect(result.model.length).toBeGreaterThan(0)
    })

    it('route accepts optional hint without error', async () => {
      const result = await run(Effect.flatMap(LlmRouter, r => r.route({ hint: 'prefer-fast', role: 'georges' })))
      expect(result.model).toBeTypeOf('string')
    })
  })
}

// ─── StaticLlmRouter ─────────────────────────────────────────────────────────

runContract('StaticLlmRouter', () => ManagedRuntime.make(StaticLlmRouter.layer))
