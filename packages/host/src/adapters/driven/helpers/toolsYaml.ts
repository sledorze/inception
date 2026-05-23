import { Effect, FileSystem, Schema } from 'effect'
import { parse as parseYaml } from 'yaml'
import { ToolEntrySchema, type ToolEntry } from '../../../domain/toolEntry.ts'
import { makeRegistryFromReader } from './makeToolRegistry.ts'

export type { ToolEntry } from '../../../domain/toolEntry.ts'

class ToolsYamlError extends Schema.TaggedErrorClass<ToolsYamlError>()('@app/host/ToolsYamlError', {
  cause: Schema.Defect,
  message: Schema.String,
}) {}

const ToolsFileSchema = Schema.Struct({
  tools: Schema.Array(ToolEntrySchema),
})

// Static registry — delegates to the shared factory with an `Effect.succeed`
// reader so role-scoping and `ToolNotFound` semantics are defined in exactly
// one place (see `makeToolRegistry.ts`).
export const makeRegistry = (entries: readonly ToolEntry[]) => makeRegistryFromReader(Effect.succeed(entries))

export const loadYamlTools = (filePath: string): Effect.Effect<readonly ToolEntry[], never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const raw = yield* fs
      .readFileString(filePath)
      .pipe(Effect.mapError(cause => new ToolsYamlError({ cause, message: `Cannot read ${filePath}` })))
    const parsed = yield* Effect.try({
      catch: cause => new ToolsYamlError({ cause, message: `Cannot parse YAML in ${filePath}` }),
      try: () => parseYaml(raw) as unknown,
    })
    const validated = yield* Schema.decodeUnknownEffect(ToolsFileSchema)(parsed).pipe(
      Effect.mapError(e => new ToolsYamlError({ cause: e, message: `Invalid tools.yaml schema` })),
    )
    return validated.tools
  }).pipe(Effect.orDie)
