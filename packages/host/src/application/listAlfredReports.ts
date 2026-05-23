import { Effect } from 'effect'
import { ContentStore } from '../ports/driven/ContentStore.ts'

export interface AlfredReportSummary {
  readonly name: string
  readonly ref: string
}

/**
 * Lists every named ref under the `alfred-reports/` prefix in ContentStore.
 * L1.3: returns ref names only — never the blob bytes the refs point at.
 */
export const listAlfredReports = Effect.fn('Application.listAlfredReports')(function* () {
  const cs = yield* ContentStore
  const refs = yield* cs.refList('alfred-reports/').pipe(Effect.orDie)
  return refs.map(
    (ref): AlfredReportSummary => ({
      name: ref.slice('alfred-reports/'.length),
      ref,
    }),
  )
})
