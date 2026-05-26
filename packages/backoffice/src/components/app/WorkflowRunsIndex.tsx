import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Card } from '@app/design-system/card'
import { Button } from '@app/design-system/button'
import type { WorkflowRunSummary } from '../../atoms.ts'
import { workflowRunsAtom, workflowRunsView } from '../../atoms.ts'
import { WorkflowRunRow } from './WorkflowRunRow.tsx'

function groupByWorkflow(runs: readonly WorkflowRunSummary[]): Map<string, WorkflowRunSummary[]> {
  const groups = new Map<string, WorkflowRunSummary[]>()
  for (const run of runs) {
    const existing = groups.get(run.workflowId) ?? []
    existing.push(run)
    groups.set(run.workflowId, existing)
  }
  return groups
}

export function WorkflowRunsIndex() {
  const view = useAtomValue(workflowRunsView)
  const refresh = useAtomRefresh(workflowRunsAtom)

  const runs = view._tag === 'Ready' ? view.value : []
  const error = view._tag === 'Error' ? view.message : null
  const groups = groupByWorkflow(runs)

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Workflow Runs</h2>
        <Button data-testid="workflow-runs-refresh" onClick={refresh} size="sm" type="button" variant="secondary">
          Refresh
        </Button>
      </div>
      {error !== null && <p className="text-sm text-destructive">{error}</p>}
      {view._tag === 'Loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
      {runs.length === 0 && view._tag === 'Ready' && (
        <p className="text-sm text-muted-foreground">No workflow runs recorded yet.</p>
      )}
      {[...groups.entries()].map(([workflowId, wfRuns]) => (
        <div key={workflowId} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{workflowId}</h3>
          {wfRuns.map(run => (
            <WorkflowRunRow key={run.runId} run={run} />
          ))}
        </div>
      ))}
    </Card>
  )
}
