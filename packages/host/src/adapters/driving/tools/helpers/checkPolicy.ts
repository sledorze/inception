/**
 * L1.5 gate. Yields `PolicyGate` from context and adapts its structured
 * error to the `{ message }` shape every toolkit handler must return.
 */
import { Effect } from 'effect'
import { PolicyGate } from '../../../../ports/driven/PolicyGate.ts'

export const checkPolicy = (toolName: string): Effect.Effect<void, { message: string }, PolicyGate> =>
  Effect.gen(function* () {
    const policyGate = yield* PolicyGate
    yield* policyGate.check(toolName).pipe(Effect.mapError(e => ({ message: e.reason })))
  })
