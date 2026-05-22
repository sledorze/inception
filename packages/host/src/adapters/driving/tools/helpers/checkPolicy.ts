/**
 * L1.5 gate wrapper. Adapts `PolicyGate.check`'s structured error to the
 * shape every toolkit handler must return (`{ message }`). Captured once at
 * layer build time and passed via `ToolHandlerDeps.checkPolicy`.
 */
import { type Context, Effect } from 'effect'
import type { PolicyGate } from '../../../../ports/driven/PolicyGate.ts'

export const makeCheckPolicy =
  (policyGate: Context.Service.Shape<typeof PolicyGate>) =>
  (toolName: string): Effect.Effect<void, { message: string }> =>
    policyGate.check(toolName).pipe(Effect.mapError(e => ({ message: e.reason })))
