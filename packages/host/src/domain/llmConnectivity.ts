import { Context, Effect, Layer, TxRef } from 'effect'

export interface LlmConnectivityState {
  readonly url: string
  // Incremented on every setUrl call — allows awaitUrlChange to unblock even when
  // the new URL value is the same as the previous one (re-save same URL case).
  readonly epoch: number
  readonly status: 'ok' | 'unreachable' | 'unknown'
  readonly lastError: string | null
  readonly lastGoodUrl: string | null
}

export interface LlmConnectivityService {
  readonly setUrl: (url: string) => Effect.Effect<void>
  readonly setError: (url: string, err: string) => Effect.Effect<void>
  readonly setOk: (url: string) => Effect.Effect<void>
  readonly awaitUrlChange: (fromUrl: string) => Effect.Effect<void>
  // Synchronous read — safe in single-threaded Node; avoids requiring Effect context
  // in the Settings GET route handler. Callers that need transactional consistency
  // should use TxRef.get directly inside Effect.tx.
  readonly getState: () => LlmConnectivityState
}

const makeLlmConnectivity = (): LlmConnectivityService => {
  const ref = TxRef.makeUnsafe<LlmConnectivityState>({
    epoch: 0,
    lastError: null,
    lastGoodUrl: null,
    status: 'unknown',
    url: '',
  })
  return {
    awaitUrlChange: fromUrl =>
      // Two-step: capture epoch atomically, then block until epoch advances or URL differs.
      // Using epoch (not just URL value) means re-saving the same URL also unblocks the waiter,
      // preventing a deadlock when the user saves an unchanged URL after a TransportError.
      Effect.gen(function* () {
        const fromEpoch = yield* Effect.tx(Effect.map(TxRef.get(ref), s => s.epoch))
        yield* Effect.tx(
          Effect.gen(function* () {
            const { epoch, url } = yield* TxRef.get(ref)
            if (url === fromUrl && epoch === fromEpoch) {
              return yield* Effect.txRetry
            }
          }),
        )
      }),
    getState: () => ref.value,
    setError: (url, err) => TxRef.update(ref, s => ({ ...s, lastError: err, status: 'unreachable' as const, url })),
    setOk: url =>
      TxRef.update(ref, s => ({
        ...s,
        lastError: null,
        lastGoodUrl: url,
        status: 'ok' as const,
        url,
      })),
    setUrl: url => TxRef.update(ref, s => ({ ...s, epoch: s.epoch + 1, status: 'unknown' as const, url })),
  }
}

export const LlmConnectivity = Context.Reference<LlmConnectivityService>('@app/host/LlmConnectivity', {
  defaultValue: makeLlmConnectivity,
})

// Layer.sync (not Layer.succeed) so each test scope gets a fresh, isolated TxRef.
// Layer.succeed(tag, makeLlmConnectivity()) would call makeLlmConnectivity() once at
// module-load time and share that singleton across ALL tests — test ordering effects.
export const LlmConnectivityLayer = Layer.sync(LlmConnectivity, makeLlmConnectivity)
