import { describe, it } from '@effect/vitest'
import { assert } from '@effect/vitest'
import { Effect, Fiber } from 'effect'
import { LlmConnectivity, LlmConnectivityLayer } from '../../src/domain/llmConnectivity.ts'

describe('LlmConnectivity', () => {
  it.effect('default instance starts as unknown', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      const state = conn.getState()
      assert.strictEqual(state.status, 'unknown')
      assert.strictEqual(state.lastError, null)
      assert.strictEqual(state.lastGoodUrl, null)
    }),
  )

  it.effect('setOk records url as ok and clears lastError', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setOk('http://localhost:1234/v1')
      const state = conn.getState()
      assert.strictEqual(state.status, 'ok')
      assert.strictEqual(state.url, 'http://localhost:1234/v1')
      assert.strictEqual(state.lastGoodUrl, 'http://localhost:1234/v1')
      assert.strictEqual(state.lastError, null)
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('setError marks unreachable with error message', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setError('http://bad:9999/v1', 'ECONNREFUSED')
      const state = conn.getState()
      assert.strictEqual(state.status, 'unreachable')
      assert.strictEqual(state.lastError, 'ECONNREFUSED')
      assert.strictEqual(state.url, 'http://bad:9999/v1')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('setOk after setError clears the error and records lastGoodUrl', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setError('http://host:1234/v1', 'timeout')
      yield* conn.setOk('http://host:1234/v1')
      const state = conn.getState()
      assert.strictEqual(state.status, 'ok')
      assert.strictEqual(state.lastError, null)
      assert.strictEqual(state.lastGoodUrl, 'http://host:1234/v1')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('awaitUrlChange unblocks when setUrl is called with a new URL', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setUrl('http://old:1234/v1')

      // Fork the waiter before the commit so it's already blocked when setUrl fires.
      const waiterFiber = yield* Effect.forkChild(conn.awaitUrlChange('http://old:1234/v1'))

      yield* conn.setUrl('http://new:5678/v1')
      yield* Fiber.join(waiterFiber)

      assert.strictEqual(conn.getState().url, 'http://new:5678/v1')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('awaitUrlChange returns immediately when URL is already different', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setUrl('http://current:1234/v1')
      // Waiting for a different "from" value — should not block at all.
      yield* conn.awaitUrlChange('http://other:9999/v1')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('shared LlmConnectivityLayer instance is visible across yields', () =>
    Effect.gen(function* () {
      // Two yields on LlmConnectivity within the same provided layer must return
      // the same underlying TxRef — not two independent default instances.
      const conn1 = yield* LlmConnectivity
      const conn2 = yield* LlmConnectivity
      yield* conn1.setOk('http://host:1234/v1')
      assert.strictEqual(conn2.getState().url, 'http://host:1234/v1')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('setUrl resets status to unknown', () =>
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      yield* conn.setOk('http://host:1234/v1')
      yield* conn.setUrl('http://new:5678/v1')
      assert.strictEqual(conn.getState().status, 'unknown')
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )

  it.effect('awaitUrlChange unblocks when setUrl is called with the SAME URL (epoch advances)', () =>
    // Regression guard: re-saving an unchanged URL must still unblock the waiter.
    // Without the epoch, url===fromUrl stays true after the TxRef write → deadlock.
    Effect.gen(function* () {
      const conn = yield* LlmConnectivity
      const sameUrl = 'http://host:1234/v1'
      yield* conn.setUrl(sameUrl)

      const waiterFiber = yield* Effect.forkChild(conn.awaitUrlChange(sameUrl))

      // Yield to the fiber scheduler so the child captures the current epoch
      // before the parent advances it. Without this yield, the parent might call
      // setUrl (epoch++) before the child's first Effect.tx, causing the child to
      // capture the new epoch as fromEpoch and block indefinitely.
      yield* Effect.yieldNow

      // Re-save the identical URL — epoch increments, waiter must unblock.
      yield* conn.setUrl(sameUrl)
      yield* Fiber.join(waiterFiber)

      assert.strictEqual(conn.getState().url, sameUrl)
    }).pipe(Effect.provide(LlmConnectivityLayer)),
  )
})
