/**
 * In-memory `GitLog` adapter for tests.
 *
 * Pass a static list of commits; `lastCommitMatching` returns the most-recent
 * one whose body contains the grep pattern as a substring. No git CLI, no
 * spawn — pure data.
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
            Effect.sync(() => commits.find(c => c.body.includes(grepPattern))),
        }),
      ),
    ),
}
