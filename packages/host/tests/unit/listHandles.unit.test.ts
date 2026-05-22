import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { InMemoryDataHandleRegistry } from '../../src/adapters/driven/InMemoryDataHandleRegistry.ts'
import { listHandles } from '../../src/application/listHandles.ts'
import { DataHandleRegistry } from '../../src/ports/driven/DataHandle.ts'
import type { DataHandle, HandleShape } from '../../src/ports/driven/DataHandle.ts'

const makeFake = (id: string, alive = true): DataHandle => {
  let isAliveRef = alive
  return {
    fetchShape: () =>
      Effect.succeed<HandleShape>({
        redactedSample: { col_a: '***', col_b: 42 },
        schema: { columns: [{ name: 'col_a', type: 'string' }] },
      }),
    id,
    isAlive: () => Effect.sync(() => isAliveRef),
    revoke: () =>
      Effect.sync(() => {
        isAliveRef = false
      }),
    runScript: () => Effect.die('not used in this test'),
  }
}

describe('listHandles', () => {
  it.effect('returns an empty array when no handles are registered', () =>
    Effect.gen(function* () {
      const items = yield* listHandles()
      expect(items).toEqual([])
    }).pipe(Effect.provide(InMemoryDataHandleRegistry.layer())),
  )

  it.effect('summarises every registered handle as { id, schema, redactedSample, isAlive }', () =>
    Effect.gen(function* () {
      const reg = yield* DataHandleRegistry
      yield* reg.register(makeFake('h-alive'))
      yield* reg.register(makeFake('h-dead', false))
      const items = yield* listHandles()
      expect(items.map(i => i.id).toSorted()).toEqual(['h-alive', 'h-dead'])
      const alive = items.find(i => i.id === 'h-alive')!
      expect(alive.isAlive).toBe(true)
      expect(alive.schema).toEqual({ columns: [{ name: 'col_a', type: 'string' }] })
      expect(alive.redactedSample).toEqual({ col_a: '***', col_b: 42 })
    }).pipe(Effect.provide(InMemoryDataHandleRegistry.layer())),
  )

  it.effect('reflects revoked handles as isAlive: false (L1.3-safe)', () =>
    Effect.gen(function* () {
      const reg = yield* DataHandleRegistry
      const h = makeFake('h-revoke')
      yield* reg.register(h)
      yield* h.revoke()
      const items = yield* listHandles()
      expect(items.find(i => i.id === 'h-revoke')?.isAlive).toBe(false)
    }).pipe(Effect.provide(InMemoryDataHandleRegistry.layer())),
  )
})

describe('listHandles — L1.3 leak guard', () => {
  it.effect('returned items never carry raw bytes (only HandleShape fields)', () =>
    Effect.gen(function* () {
      const reg = yield* DataHandleRegistry
      yield* reg.register(makeFake('h-1'))
      const items = yield* listHandles()
      for (const item of items) {
        expect('rawBytes' in (item as Record<string, unknown>)).toBe(false)
        expect('scriptSource' in (item as Record<string, unknown>)).toBe(false)
      }
    }).pipe(Effect.provide(InMemoryDataHandleRegistry.layer())),
  )
})
