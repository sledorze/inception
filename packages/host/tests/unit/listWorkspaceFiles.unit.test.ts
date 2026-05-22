import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { InMemoryWorkspaceMount } from '../../src/adapters/driven/InMemoryWorkspaceMount.ts'
import { listWorkspaceFiles } from '../../src/application/listWorkspaceFiles.ts'
import { WorkspaceMount } from '../../src/ports/driven/WorkspaceMount.ts'

describe('listWorkspaceFiles', () => {
  it.effect('returns an empty file list for a fresh workspace', () =>
    Effect.gen(function* () {
      const result = yield* listWorkspaceFiles()
      expect(result.files).toEqual([])
    }).pipe(Effect.provide(InMemoryWorkspaceMount.layer())),
  )

  it.effect('returns paths only — no file contents (L1.3)', () =>
    Effect.gen(function* () {
      const wm = yield* WorkspaceMount
      yield* wm.write('alpha.txt', 'secret-bytes').pipe(Effect.orDie)
      yield* wm.write('beta.txt', 'more-secret').pipe(Effect.orDie)
      const { files } = yield* listWorkspaceFiles()
      expect(files.toSorted()).toEqual(['alpha.txt', 'beta.txt'])
    }).pipe(Effect.provide(InMemoryWorkspaceMount.layer())),
  )
})
