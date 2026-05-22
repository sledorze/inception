import { Effect, FileSystem, Schema } from 'effect'
import { parse as parseYaml } from 'yaml'
import { ToolNotFound, ToolRegistry } from '../../../ports/driven/ToolRegistry.ts'
import type { ToolDescriptor } from '../../../ports/driven/ToolRegistry.ts'

export class ToolsYamlError extends Schema.TaggedErrorClass<ToolsYamlError>()('@app/host/ToolsYamlError', {
  cause: Schema.Defect,
  message: Schema.String,
}) {}

const ToolEntrySchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Unknown,
  name: Schema.String,
  roles: Schema.Array(Schema.String),
})

const ToolsFileSchema = Schema.Struct({
  tools: Schema.Array(ToolEntrySchema),
})

export type ToolEntry = typeof ToolEntrySchema.Type

export const makeRegistry = (entries: readonly ToolEntry[]) => {
  const byName = new Map<string, ToolEntry>(entries.map(e => [e.name, e]))

  return ToolRegistry.of({
    get: name =>
      Effect.gen(function* () {
        const entry = byName.get(name)
        if (entry === undefined) {
          return yield* new ToolNotFound({ name })
        }
        const descriptor: ToolDescriptor = {
          description: entry.description,
          inputSchema: entry.inputSchema,
          name: entry.name,
        }
        return descriptor
      }),

    listTools: role => {
      const visible = entries
        .filter(e => e.roles.length === 0 || e.roles.includes(role))
        .map(
          (e): ToolDescriptor => ({
            description: e.description,
            inputSchema: e.inputSchema,
            name: e.name,
          }),
        )
      return Effect.succeed(visible)
    },
  })
}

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
