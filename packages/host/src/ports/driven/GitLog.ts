/**
 * Read-only access to `git log` from the host trust domain.
 *
 * Introduced to unblock the meta-loop migration (TODO 17.5; PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor`). The shell script
 * `scripts/loop-health.sh` reads `git log --grep=… --format=…` for L2 + L5
 * checks; those checks have to migrate behind a typed port (L1.3
 * code-over-data, L2.14 hex boundaries) before the script can be retired.
 *
 * Narrow API by design: only the operations meta-loop checks actually need.
 * Expand on real demand, not speculation.
 */
import type { Effect } from 'effect'
import { Context, Schema } from 'effect'

export type GitCommitInfo = {
  readonly sha: string
  readonly /** ISO-8601 author date with millisecond precision (`YYYY-MM-DDTHH:mm:ss.sssZ`), matching `Date.prototype.toISOString()`. Adapters MUST emit this shape so string comparison is contract. */ date: string
  readonly /** Unix seconds */ unixTs: number
  readonly /** Full commit message body */ body: string
}

export const GitLogErrorTag = '@app/host/GitLogError' as const
export class GitLogError extends Schema.TaggedErrorClass<GitLogError>()(GitLogErrorTag, {
  cause: Schema.Defect,
}) {}

export class GitLog extends Context.Service<
  GitLog,
  {
    /**
     * Most-recent commit whose message matches the given pattern.
     * `grepPattern` is a **POSIX-extended regex** (matches `git log --grep`
     * default semantics). Returns `undefined` if no commit matches.
     */
    readonly lastCommitMatching: (grepPattern: string) => Effect.Effect<GitCommitInfo | undefined, GitLogError>
  }
>()('@app/host/ports/driven/GitLog') {}
