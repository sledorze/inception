/**
 * Protocol contract test for the CassetteStore driven port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 * Laws exercised: L2.14 (port contract).
 */
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect, Layer, ManagedRuntime, Option } from 'effect'
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { FileSystemCassetteStore } from '../../src/adapters/driven/FileSystemCassetteStore.ts'
import { InMemoryCassetteStore } from '../../src/adapters/driven/InMemoryCassetteStore.ts'
import { CassetteStore } from '../../src/ports/driven/CassetteStore.ts'

function runContract(name: string, makeLayer: () => Promise<ManagedRuntime.ManagedRuntime<CassetteStore, never>>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<CassetteStore, never>

    beforeAll(async () => {
      rt = await makeLayer()
    })

    afterAll(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, CassetteStore>) => rt.runPromise(effect)

    it('read returns None for unknown hash', async () => {
      const result = await run(Effect.flatMap(CassetteStore, s => s.read('deadbeef')))
      expect(Option.isNone(result)).toBe(true)
    })

    it('write then read returns the stored content', async () => {
      const content = '{"id":"test-cassette","choices":[]}'
      await run(Effect.flatMap(CassetteStore, s => s.write('abc123', content)))
      const result = await run(Effect.flatMap(CassetteStore, s => s.read('abc123')))
      expect(Option.isSome(result) && result.value).toBe(content)
    })

    it('write is idempotent — second write overwrites', async () => {
      const first = '{"v":1}'
      const second = '{"v":2}'
      await run(
        Effect.flatMap(CassetteStore, s =>
          s.write('overwrite-key', first).pipe(Effect.flatMap(() => s.write('overwrite-key', second))),
        ),
      )
      const result = await run(Effect.flatMap(CassetteStore, s => s.read('overwrite-key')))
      expect(Option.isSome(result) && result.value).toBe(second)
    })

    it('reads from different hashes are independent', async () => {
      await run(
        Effect.flatMap(CassetteStore, s =>
          s.write('hash-a', 'content-a').pipe(Effect.flatMap(() => s.write('hash-b', 'content-b'))),
        ),
      )
      const [a, b] = await run(Effect.flatMap(CassetteStore, s => Effect.all([s.read('hash-a'), s.read('hash-b')])))
      expect(Option.isSome(a) && a.value).toBe('content-a')
      expect(Option.isSome(b) && b.value).toBe('content-b')
    })
  })
}

// ─── InMemoryCassetteStore ────────────────────────────────────────────────────

runContract('InMemoryCassetteStore', async () => ManagedRuntime.make(InMemoryCassetteStore.layer()))

// ─── FileSystemCassetteStore ──────────────────────────────────────────────────

runContract('FileSystemCassetteStore', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cassette-test-'))
  return ManagedRuntime.make(
    FileSystemCassetteStore.layer(dir).pipe(
      // @effect/platform-node subpath import — avoids barrel side-effects in @effect/vitest context
      Layer.provide(NodeFileSystem.layer),
    ),
  )
})
