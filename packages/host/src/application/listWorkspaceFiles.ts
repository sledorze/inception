import { Effect } from 'effect'
import { WorkspaceMount } from '../ports/driven/WorkspaceMount.ts'

export interface WorkspaceListing {
  readonly files: readonly string[]
}

/**
 * Lists every file in the workspace root. L1.3: returns file paths only — never
 * file contents (use WorkspaceMount.read for that via runScript-mediated flows).
 */
export const listWorkspaceFiles = Effect.fn('Application.listWorkspaceFiles')(function* () {
  const wm = yield* WorkspaceMount
  const files = yield* wm.list('.').pipe(Effect.orDie)
  const listing: WorkspaceListing = { files }
  return listing
})
