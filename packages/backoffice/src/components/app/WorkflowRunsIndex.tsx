import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Card } from '@app/design-system/card'
import { Button } from '@app/design-system/button'
import { cn } from '@app/design-system/utils'
import type { WorkflowRunSummary } from '../../atoms.ts'
import { workflowRunsAtom, workflowRunsView } from '../../atoms.ts'

const STATUS_CLASSES: Record<WorkflowRunSummary['status'], string> = {
  cancelled: 'bg-muted text-muted-foreground',
  completed: 'bg-success text-foreground',
  failed: 'bg-destructive text-destructive-foreground',
  running: 'bg-primary text-primary-foreground',
}

function RunRow({ run }: { run: WorkflowRunSummary }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs text-foreground">{run.runId}</p>
          <p className="text-xs text-muted-foreground">
            {run.workflowId} · v{run.version} · {new Date(run.startedAt).toLocaleString()}
          </p>
        </div>
        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium', STATUS_CLASSES[run.status])}>
          {run.status}
        </span>
      </div>
      {run.durationMs !== undefined && (
        <p className="mt-1 text-xs text-muted-foreground">
          {run.stepCount !== undefined ? `${run.stepCount} steps · ` : ''}
          {run.durationMs}ms
        </p>
      )}
      {run.error !== undefined && (
        <p className="mt-1 text-xs text-destructive">
          {run.failedStepId !== undefined ? `Step ${run.failedStepId}: ` : ''}
          {run.error}
        </p>
      )}
    </div>
  )
}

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
            <RunRow key={run.runId} run={run} />
          ))}
        </div>
      ))}
    </Card>
  )
}
