import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { AlfredReportNotFound, getAlfredReport } from '../../src/application/getAlfredReport.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'

const encoder = new TextEncoder()

describe('getAlfredReport', () => {
  it.effect('returns the decoded report content for a published name', () =>
    Effect.gen(function* () {
      const cs = yield* ContentStore
      const body = 'Alfred report body — markdown allowed.'
      const hash = yield* cs.put(encoder.encode(body)).pipe(Effect.orDie)
      yield* cs.refSet('alfred-reports/2026-05-22-review', hash).pipe(Effect.orDie)

      const report = yield* getAlfredReport('2026-05-22-review')
      expect(report.name).toEqual('2026-05-22-review')
      expect(report.content).toEqual(body)
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )

  it.effect('fails with AlfredReportNotFound when the ref is missing', () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(getAlfredReport('does-not-exist'))
      expect(err).toBeInstanceOf(AlfredReportNotFound)
      expect(err.ref).toBe('alfred-reports/does-not-exist')
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )
})
