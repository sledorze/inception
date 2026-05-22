import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { listContentRefs } from '../../src/application/listContentRefs.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'

const encoder = new TextEncoder()
const bytes = (s: string) => encoder.encode(s)

describe('listContentRefs', () => {
  it.effect('returns an empty array when no refs have been put', () =>
    Effect.gen(function* () {
      const refs = yield* listContentRefs()
      expect(refs).toEqual([])
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )

  it.effect('returns one entry per named ref (L1.3: ref names only, no blob bytes)', () =>
    Effect.gen(function* () {
      const cs = yield* ContentStore
      const h1 = yield* cs.put(bytes('payload-1')).pipe(Effect.orDie)
      const h2 = yield* cs.put(bytes('payload-2')).pipe(Effect.orDie)
      yield* cs.refSet('cap/alpha', h1).pipe(Effect.orDie)
      yield* cs.refSet('cap/beta', h2).pipe(Effect.orDie)
      const refs = yield* listContentRefs()
      expect(refs.map(r => r.ref).toSorted()).toEqual(['cap/alpha', 'cap/beta'])
      for (const r of refs) {
        expect('content' in (r as Record<string, unknown>)).toBe(false)
      }
    }).pipe(Effect.provide(InMemoryContentStore.layer)),
  )
})
