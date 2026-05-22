import { Effect } from 'effect'
import { ContentStore } from '../ports/driven/ContentStore.ts'

export interface ContentRefSummary {
  readonly ref: string
}

/**
 * Lists every named ref in the ContentStore. L1.3: returns ref names only —
 * never the blob bytes the refs point at.
 */
export const listContentRefs = Effect.fn('Application.listContentRefs')(function* () {
  const cs = yield* ContentStore
  const refs = yield* cs.refList('').pipe(Effect.orDie)
  return refs.map((ref): ContentRefSummary => ({ ref }))
})
