import { Effect, Schema } from 'effect'
import { ContentStore } from '../ports/driven/ContentStore.ts'

const decoder = new TextDecoder()

export const AlfredReportNotFoundTag = '@app/host/AlfredReportNotFound' as const
export class AlfredReportNotFound extends Schema.TaggedErrorClass<AlfredReportNotFound>()(AlfredReportNotFoundTag, {
  ref: Schema.String,
}) {}

export interface AlfredReportDetail {
  readonly content: string
  readonly name: string
}

/**
 * Reads a single Alfred report from ContentStore. The ref name is
 * `alfred-reports/<name>`; the caller passes `<name>` only.
 */
export const getAlfredReport = Effect.fn('Application.getAlfredReport')(function* (name: string) {
  const cs = yield* ContentStore
  const ref = `alfred-reports/${name}`
  const hash = yield* cs.refGet(ref).pipe(Effect.orDie)
  if (hash === undefined) {
    return yield* new AlfredReportNotFound({ ref })
  }
  const bytes = yield* cs.get(hash).pipe(Effect.orDie)
  if (bytes === undefined) {
    return yield* new AlfredReportNotFound({ ref })
  }
  return { content: decoder.decode(bytes), name } satisfies AlfredReportDetail
})
