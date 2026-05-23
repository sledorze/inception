/**
 * In-memory `GitLog` adapter for tests.
 *
 * `lastCommitMatching` treats `grepPattern` as a **POSIX-extended regex**,
 * matching `git log --grep` semantics. Callers that want literal substring
 * matching must escape regex metacharacters themselves.
 */
import { Effect, Layer } from 'effect'
import { GitLog, type GitCommitInfo } from '../../ports/driven/GitLog.ts'

export const InMemoryGitLog = {
  /** `commits` should be passed in reverse-chronological order (newest first). */
  layer: (commits: readonly GitCommitInfo[]) =>
    Layer.effect(
      GitLog,
      Effect.succeed(
        GitLog.of({
          lastCommitMatching: (grepPattern: string) =>
            Effect.sync(() => {
              const re = new RegExp(grepPattern, 'u')
              return commits.find(c => re.test(c.body))
            }),
        }),
      ),
    ),
}
