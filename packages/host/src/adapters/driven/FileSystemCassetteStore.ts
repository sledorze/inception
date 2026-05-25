import { Effect, FileSystem, Layer, Option } from 'effect'
import { CassetteStore, CassetteStoreError } from '../../ports/driven/CassetteStore.ts'

export const FileSystemCassetteStore = {
  layer: (cassetteDir: string): Layer.Layer<CassetteStore, never, FileSystem.FileSystem> =>
    Layer.effect(
      CassetteStore,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        return CassetteStore.of({
          read: hash =>
            fs.readFileString(`${cassetteDir}/${hash}.json`).pipe(
              Effect.map(Option.some),
              Effect.orElseSucceed(() => Option.none()),
            ),
          write: (hash, content) =>
            fs.makeDirectory(cassetteDir, { recursive: true }).pipe(
              Effect.flatMap(() => fs.writeFileString(`${cassetteDir}/${hash}.json`, content)),
              Effect.mapError(cause => new CassetteStoreError({ cause })),
            ),
        })
      }),
    ),
}
