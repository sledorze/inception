import { Context, Effect, Layer, TxRef } from 'effect'

export interface LlmConnectivityState {
  readonly url: string
  readonly status: 'ok' | 'unreachable' | 'unknown'
  readonly lastError: string | null
  readonly lastGoodUrl: string | null
}

export interface LlmConnectivityService {
  readonly setUrl: (url: string) => Effect.Effect<void>
  readonly setError: (url: string, err: string) => Effect.Effect<void>
  readonly setOk: (url: string) => Effect.Effect<void>
  readonly awaitUrlChange: (fromUrl: string) => Effect.Effect<void>
  readonly getState: () => LlmConnectivityState
}

const makeLlmConnectivity = (): LlmConnectivityService => {
  const ref = TxRef.makeUnsafe<LlmConnectivityState>({
    lastError: null,
    lastGoodUrl: null,
    status: 'unknown',
    url: '',
  })
  return {
    awaitUrlChange: fromUrl =>
      Effect.tx(
        Effect.gen(function* () {
          const { url } = yield* TxRef.get(ref)
          if (url === fromUrl) {
            return yield* Effect.txRetry
          }
        }),
      ),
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
    setUrl: url => TxRef.update(ref, s => ({ ...s, status: 'unknown' as const, url })),
  }
}

export const LlmConnectivity = Context.Reference<LlmConnectivityService>('@app/host/LlmConnectivity', {
  defaultValue: makeLlmConnectivity,
})

export const LlmConnectivityLayer = Layer.succeed(LlmConnectivity, makeLlmConnectivity())
