import { Effect, Layer } from 'effect'
import { ToolRegistry } from '../../ports/driven/ToolRegistry.ts'
import { loadYamlTools, makeRegistry, type ToolEntry } from './helpers/toolsYaml.ts'

export type { ToolEntry } from './helpers/toolsYaml.ts'

export const InMemoryToolRegistry = {
  layer: (entries: readonly ToolEntry[]) => Layer.effect(ToolRegistry, Effect.succeed(makeRegistry(entries))),

  layerFromYamlFile: (filePath: string) =>
    Layer.effect(ToolRegistry, loadYamlTools(filePath).pipe(Effect.map(makeRegistry))),
}
