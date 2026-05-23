import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { listAlfredReports } from '../../src/application/listAlfredReports.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'

const encoder = new TextEncoder()
const bytes = (s: string) => encoder.encode(s)

describe('listAlfredReports', () => {
  it.effect('returns empty when no reports have been published', () =>
    Effect.gen(function* () {
      const reports = yield* listAlfredReports()
      expect(reports).toEqual([])
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )

  it.effect('returns one summary per alfred-reports/ ref, stripping the prefix from name', () =>
    Effect.gen(function* () {
      const cs = yield* ContentStore
      const h1 = yield* cs.put(bytes('report-one')).pipe(Effect.orDie)
      const h2 = yield* cs.put(bytes('report-two')).pipe(Effect.orDie)
      yield* cs.refSet('alfred-reports/2026-05-22-trace-review', h1).pipe(Effect.orDie)
      yield* cs.refSet('alfred-reports/2026-05-23-followup', h2).pipe(Effect.orDie)
      // A non-alfred ref must not show up.
      const h3 = yield* cs.put(bytes('other')).pipe(Effect.orDie)
      yield* cs.refSet('pain-archive/p9', h3).pipe(Effect.orDie)

      const reports = yield* listAlfredReports()
      expect(reports.map(r => r.name).toSorted()).toEqual(['2026-05-22-trace-review', '2026-05-23-followup'])
      expect(reports.every(r => r.ref.startsWith('alfred-reports/'))).toBe(true)
      // L1.3: no content/body field leaks into the listing.
      for (const r of reports) {
        expect('content' in (r as Record<string, unknown>)).toBe(false)
      }
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )
})
