import { Effect, Layer, Option, Ref } from 'effect'
import { CassetteStore } from '../../ports/driven/CassetteStore.ts'

export const InMemoryCassetteStore = {
  layer: (seed: Record<string, string> = {}): Layer.Layer<CassetteStore> =>
    Layer.effect(
      CassetteStore,
      Effect.gen(function* () {
        const store = yield* Ref.make<Map<string, string>>(new Map(Object.entries(seed)))
        return CassetteStore.of({
          read: hash => Ref.get(store).pipe(Effect.map(m => Option.fromNullishOr(m.get(hash)))),
          write: (hash, content) => Ref.update(store, m => new Map(m).set(hash, content)),
        })
      }),
    ),
}
