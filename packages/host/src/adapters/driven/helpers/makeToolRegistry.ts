/**
 * Shared `ToolRegistry` construction for any adapter that can produce a
 * `readonly ToolEntry[]` on demand. Centralises role-scoping (L2.10),
 * descriptor mapping, and `ToolNotFound` semantics so static and
 * event-sourced adapters share one implementation.
 */
import { Effect } from 'effect'
import { ToolNotFound, ToolRegistry, type ToolDescriptor } from '../../../ports/driven/ToolRegistry.ts'
import type { ToolEntry } from '../../../domain/toolEntry.ts'

const visibleToRole = (entry: ToolEntry, role: string): boolean =>
  entry.roles.length === 0 || entry.roles.includes(role)

const toDescriptor = (entry: ToolEntry): ToolDescriptor => ({
  description: entry.description,
  inputSchema: entry.inputSchema,
  name: entry.name,
})

// `read` is invoked on every call — callers wanting cached or incremental
// semantics should compose it themselves before passing it in.
export const makeRegistryFromReader = (read: Effect.Effect<readonly ToolEntry[]>) =>
  ToolRegistry.of({
    get: name =>
      read.pipe(
        Effect.flatMap(entries => {
          const entry = entries.find(e => e.name === name)
          return entry === undefined ? new ToolNotFound({ name }) : Effect.succeed(toDescriptor(entry))
        }),
      ),
    listTools: role => read.pipe(Effect.map(entries => entries.filter(e => visibleToRole(e, role)).map(toDescriptor))),
    snapshot: read,
  })
