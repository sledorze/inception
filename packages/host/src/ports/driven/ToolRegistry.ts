import type { Effect } from 'effect'
import { Context, Schema } from 'effect'
import type { ToolEntry } from '../../domain/toolEntry.ts'

export interface ToolDescriptor {
  readonly name: string
  readonly description: string
  readonly inputSchema: unknown
}

export class ToolNotFound extends Schema.TaggedErrorClass<ToolNotFound>()('@app/host/ToolNotFound', {
  name: Schema.String,
}) {}

export class ToolRegistry extends Context.Service<
  ToolRegistry,
  {
    readonly listTools: (role: string) => Effect.Effect<readonly ToolDescriptor[]>
    readonly get: (name: string) => Effect.Effect<ToolDescriptor, ToolNotFound>
    // Snapshot the full entries (including `roles` and `inputSchema`) — used
    // by the Host's ToolSnapshotPublished publisher (PAIN
    // host-toolsnapshot-publisher-not-wired). Privileged surface: do not
    // expose to Georges, who must continue going through `listTools(role)`.
    readonly snapshot: Effect.Effect<readonly ToolEntry[]>
  }
>()('@app/host/ports/driven/ToolRegistry') {}
