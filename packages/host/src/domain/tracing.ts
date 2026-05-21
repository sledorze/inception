import { Context } from 'effect'
import { bootstrapCorrelationId, type CorrelationId } from './ids.ts'

export const CurrentCorrelationId = Context.Reference<CorrelationId>('@app/host/CurrentCorrelationId', {
  defaultValue: () => bootstrapCorrelationId,
})

// Active tenant for the current request (L1.9 §13).
// Bound by `withTenant` middleware from the `X-Tenant-Id` header.
// Default 'default' keeps bootstrap/seed events correctly scoped.
export const CurrentTenantId = Context.Reference<string>('@app/host/CurrentTenantId', {
  defaultValue: () => 'default',
})

// Identity of the current agent session actor (§9 taxonomy).
// Default 'georges' is backward-compatible for all existing tool calls.
// Alfred sessions override this to 'alfred' via Effect.provideService in the daemon fiber.
export type AgentActor = 'georges' | 'alfred'

export const CurrentSessionActor = Context.Reference<AgentActor>('@app/host/CurrentSessionActor', {
  defaultValue: () => 'georges',
})
