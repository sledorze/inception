/**
 * Production `GitLog` adapter — spawns `git log` via Effect's `ChildProcess`.
 *
 * Runs in the **host trust domain** (NOT under `SandboxExecutor`). The
 * meta-loop checks that need git history have no other path: the Wasmtime
 * sandbox cannot reach the filesystem, by design. This adapter is the
 * narrow seam where that capability is granted, attenuated to a single
 * read-only operation with fixed flags (Miller-cluster discipline).
 *
 * Security: `grepPattern` is passed via argv (NOT shell), so it cannot
 * inject shell metacharacters. Git interprets it as POSIX-extended regex,
 * matching `InMemoryGitLog`'s semantics (pinned by the contract test in
 * `tests/protocol/GitLog.spec.ts`).
 */
import { Effect, Layer, Stream } from 'effect'
import { ChildProcess } from 'effect/unstable/process'
import { ChildProcessSpawner } from 'effect/unstable/process/ChildProcessSpawner'
import { GitLog, GitLogError, type GitCommitInfo } from '../../ports/driven/GitLog.ts'

const SEPARATOR = '<<<INCEPTION_GIT_FIELD>>>'

const parseOutput = (stdout: string): GitCommitInfo | undefined => {
  const trimmed = stdout.trim()
  if (trimmed.length === 0) {
    return undefined
  }
  const [sha, date, unixTsStr, body] = trimmed.split(SEPARATOR)
  if (sha === undefined || date === undefined || unixTsStr === undefined || body === undefined) {
    throw new Error(`unexpected git log format: ${trimmed.slice(0, 200)}`)
  }
  return { body: body.trim(), date, sha, unixTs: Number(unixTsStr) }
}

export const NodeGitLog = {
  layer: (cwd: string) =>
    Layer.effect(
      GitLog,
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner
        return GitLog.of({
          lastCommitMatching: (grepPattern: string) =>
            Effect.scoped(
              Effect.gen(function* () {
                const cmd = ChildProcess.make(
                  'git',
                  [
                    'log',
                    '--max-count=1',
                    `--format=%H${SEPARATOR}%aI${SEPARATOR}%at${SEPARATOR}%B`,
                    '--grep',
                    grepPattern,
                  ],
                  { cwd },
                )
                const handle = yield* spawner.spawn(cmd)
                const stdout = yield* Stream.mkString(Stream.decodeText(handle.stdout))
                yield* handle.exitCode
                return parseOutput(stdout)
              }),
            ).pipe(Effect.mapError(cause => new GitLogError({ cause }))),
        })
      }),
    ),
}
