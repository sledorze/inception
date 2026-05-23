/**
 * `ToolEntry` — domain vocabulary for a tool descriptor as stored on disk
 * (tools.yaml) or projected from runtime events. Lives in `domain/` because
 * both ports and adapters reference it; placing it under `adapters/` would
 * force ports to import across the boundary.
 */
import { Schema } from 'effect'

export const ToolEntrySchema = Schema.Struct({
  description: Schema.String,
  inputSchema: Schema.Unknown,
  name: Schema.String,
  roles: Schema.Array(Schema.String),
})

export type ToolEntry = typeof ToolEntrySchema.Type
