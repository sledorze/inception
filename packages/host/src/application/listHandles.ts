import { Effect } from 'effect'
import { DataHandleRegistry } from '../ports/driven/DataHandle.ts'

export interface HandleSummary {
  readonly id: string
  readonly schema: unknown
  readonly redactedSample: unknown
  readonly isAlive: boolean
}

/**
 * Projects every registered DataHandle into a back-office-safe summary. L1.3:
 * returns HandleShape (schema + redactedSample) only — never raw bytes; raw access
 * remains gated by DataHandle.runScript.
 */
export const listHandles = Effect.fn('Application.listHandles')(function* () {
  const reg = yield* DataHandleRegistry
  const ids = yield* reg.list()
  return yield* Effect.all(
    ids.map(id =>
      Effect.gen(function* () {
        const handle = yield* reg.get(id).pipe(Effect.orDie)
        const shape = yield* handle.fetchShape().pipe(Effect.orDie)
        const isAlive = yield* handle.isAlive()
        const summary: HandleSummary = {
          id,
          isAlive,
          redactedSample: shape.redactedSample,
          schema: shape.schema,
        }
        return summary
      }),
    ),
    { concurrency: 'unbounded' },
  )
})
