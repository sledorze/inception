/**
 * Protocol contract test for the GitLog port.
 *
 * Parametrised over all bound adapters — currently `InMemoryGitLog` (the
 * production `NodeGitLog` adapter lands when there is a runtime consumer;
 * see PAIN `meta-loop-workflow-needs-trusted-shell-executor`).
 *
 * Contract:
 *   - `lastCommitMatching(grep)` → most-recent commit whose body contains
 *     the pattern; pre-fed order (newest first) determines the winner.
 *   - `lastCommitMatching(grep)` → `undefined` when no commit matches.
 *   - Side-effect free: repeated calls return equal results.
 */
import type { Layer } from 'effect'
import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryGitLog } from '../../src/adapters/driven/InMemoryGitLog.ts'
import { GitLog, type GitCommitInfo } from '../../src/ports/driven/GitLog.ts'

const fixture: readonly GitCommitInfo[] = [
  { body: 'feat(hunt): land oxlint rule', date: '2026-05-20T00:00:00Z', sha: 'aaa11111', unixTs: 1747699200 },
  { body: 'feat(host): unrelated change', date: '2026-05-19T00:00:00Z', sha: 'bbb22222', unixTs: 1747612800 },
  { body: 'feat(hunt): earlier hunt', date: '2026-05-10T00:00:00Z', sha: 'ccc33333', unixTs: 1746835200 },
]

const adapters: ReadonlyArray<readonly [string, Layer.Layer<GitLog>]> = [
  ['InMemoryGitLog', InMemoryGitLog.layer(fixture)],
]

describe('GitLog protocol contract', () => {
  for (const [name, layer] of adapters) {
    describe(name, () => {
      it.effect('lastCommitMatching returns the newest matching commit', () =>
        Effect.gen(function* () {
          const gitLog = yield* GitLog
          const result = yield* gitLog.lastCommitMatching('hunt')
          expect(result?.sha).toBe('aaa11111')
        }).pipe(Effect.provide(layer)),
      )

      it.effect('lastCommitMatching returns undefined when no commit matches', () =>
        Effect.gen(function* () {
          const gitLog = yield* GitLog
          const result = yield* gitLog.lastCommitMatching('does-not-exist')
          expect(result).toBeUndefined()
        }).pipe(Effect.provide(layer)),
      )

      it.effect('lastCommitMatching is idempotent — same result on repeat', () =>
        Effect.gen(function* () {
          const gitLog = yield* GitLog
          const a = yield* gitLog.lastCommitMatching('hunt')
          const b = yield* gitLog.lastCommitMatching('hunt')
          expect(a).toEqual(b)
        }).pipe(Effect.provide(layer)),
      )

      // Pins regex (not substring) semantics — `--grep` is regex by default.
      // A substring-only implementation would fail this case.
      it.effect('lastCommitMatching treats pattern as POSIX-extended regex', () =>
        Effect.gen(function* () {
          const gitLog = yield* GitLog
          const result = yield* gitLog.lastCommitMatching('sweep|hunt')
          expect(result?.sha).toBe('aaa11111')
        }).pipe(Effect.provide(layer)),
      )
    })
  }
})
