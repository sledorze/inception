/**
 * Shared dependency record passed to every GeorgesToolkit handler factory.
 * Each `tools/<name>.ts` file imports this type and consumes the subset of
 * services it needs. The composition root (`adapters/driving/GeorgesToolkit.ts`)
 * yields every service once at layer build, builds `checkPolicy` and
 * `emitCorroborator` wrappers, and passes the resulting struct to each
 * factory.
 *
 * For Context.Service v4 classes, `InstanceType<typeof Tag>` is the service
 * shape (the second generic of `Context.Service<Self, Service>`).
 */
import type { Context, Effect, FileSystem, Path } from 'effect'
import type { ChildProcessSpawner } from 'effect/unstable/process/ChildProcessSpawner'
import type { CapabilityRegistry } from '../../../../ports/driven/CapabilityRegistry.ts'
import type { DataHandleRegistry } from '../../../../ports/driven/DataHandle.ts'
import type { EventStore } from '../../../../ports/driven/EventStore.ts'
import type { ToolRegistry } from '../../../../ports/driven/ToolRegistry.ts'
import type { WorkspaceMount } from '../../../../ports/driven/WorkspaceMount.ts'

type Shape<T> = Context.Service.Shape<T>

export interface ToolHandlerDeps {
  readonly registry: Shape<typeof ToolRegistry>
  readonly store: Shape<typeof EventStore>
  readonly workspace: Shape<typeof WorkspaceMount>
  readonly handleRegistry: Shape<typeof DataHandleRegistry>
  readonly capabilityRegistry: Shape<typeof CapabilityRegistry>
  readonly fs: FileSystem.FileSystem
  readonly path: Path.Path
  readonly spawner: Shape<typeof ChildProcessSpawner>
  readonly checkPolicy: (toolName: string) => Effect.Effect<void, { message: string }>
  readonly emitCorroborator: (toolName: string, payload: Record<string, unknown>) => Effect.Effect<void>
}
