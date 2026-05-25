/**
 * Unit tests for `l1OpenCountAutoStep` — the `host:l1-open-count` AUTO step
 * that replaces the shell-script L1 check (TODO 17.5).
 *
 * Tests every severity branch:
 *   openPainItems ≤ 4 → step succeeds (void)
 *   openPainItems > 4 → step fails with HostStepError (AUTO red)
 */
import { Cause, Effect, Exit } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { L1_OPEN_COUNT_KEY, l1OpenCountAutoStep } from '../../src/application/l1OpenCountAutoStep.ts'
import { HostStepError } from '../../src/ports/driven/HostStepRegistry.ts'
import { AdminQuery, AdminQueryError } from '../../src/ports/driving/AdminQuery.ts'

const makeQuery = (openPainItems: number) =>
  AdminQuery.of({
    metrics: () =>
      Effect.succeed({
        archivedPainItems: 0,
        doneTodoItems: 0,
        eventCount: openPainItems,
        openPainItems,
        openTodoItems: 0,
      }),
    pain: () => Effect.succeed([]),
    painArchive: () => Effect.succeed([]),
    todoActivity: () => Effect.succeed([]),
    trace: () => Effect.succeed([]),
    work: () => Effect.succeed([]),
    workItem: id => Effect.fail(new AdminQueryError({ cause: `not found: ${id}` })),
  })

const getStepError = (exit: Exit.Exit<void, HostStepError>): HostStepError | undefined => {
  if (Exit.isSuccess(exit)) {
    return undefined
  }
  const squashed = Cause.squash(exit.cause)
  return squashed instanceof HostStepError ? squashed : undefined
}

describe('l1OpenCountAutoStep — AUTO threshold (host:l1-open-count)', () => {
  it.effect('0 open PAIN items → step succeeds', () =>
    Effect.gen(function* () {
      const result = yield* l1OpenCountAutoStep.pipe(Effect.provideService(AdminQuery, makeQuery(0)), Effect.exit)
      expect(Exit.isSuccess(result)).toBe(true)
    }),
  )

  it.effect('4 open PAIN items (at threshold) → step succeeds', () =>
    Effect.gen(function* () {
      const result = yield* l1OpenCountAutoStep.pipe(Effect.provideService(AdminQuery, makeQuery(4)), Effect.exit)
      expect(Exit.isSuccess(result)).toBe(true)
    }),
  )

  it.effect('5 open PAIN items (above threshold) → step fails with HostStepError (AUTO red)', () =>
    Effect.gen(function* () {
      const result = yield* l1OpenCountAutoStep.pipe(Effect.provideService(AdminQuery, makeQuery(5)), Effect.exit)
      expect(Exit.isFailure(result)).toBe(true)
      const err = getStepError(result as Exit.Exit<void, HostStepError>)
      expect(err).toBeInstanceOf(HostStepError)
      expect(err?.key).toBe(L1_OPEN_COUNT_KEY)
    }),
  )

  it.effect('10 open PAIN items → step fails and error detail includes the count', () =>
    Effect.gen(function* () {
      const result = yield* l1OpenCountAutoStep.pipe(Effect.provideService(AdminQuery, makeQuery(10)), Effect.exit)
      expect(Exit.isFailure(result)).toBe(true)
      const err = getStepError(result as Exit.Exit<void, HostStepError>)
      expect(err?.detail).toContain('10')
    }),
  )
})
