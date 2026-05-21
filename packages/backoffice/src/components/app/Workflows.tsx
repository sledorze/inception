import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Link } from 'react-router'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import type { WorkflowSummary } from '../../atoms.ts'
import { triggerWorkflowAtom, triggerWorkflowView, workflowsAtom, workflowsView } from '../../atoms.ts'

const WorkflowRow = ({ workflow }: { workflow: WorkflowSummary }) => {
  const trigger = useAtomSet(triggerWorkflowAtom)
  const triggerView = useAtomValue(triggerWorkflowView)
  const waiting = triggerView.waiting

  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-card px-4 py-3">
      <div>
        <p className="text-sm font-medium text-foreground">{workflow.name}</p>
        <p className="text-xs text-muted-foreground">
          {workflow.id} · v{workflow.version} · {workflow.trigger.kind}
        </p>
      </div>
      <Button
        data-testid={`trigger-workflow-${workflow.id}`}
        disabled={waiting}
        onClick={() => trigger(workflow.id)}
        size="sm"
        type="button"
        variant="secondary"
      >
        {waiting ? 'Running…' : 'Run'}
      </Button>
    </div>
  )
}

export function Workflows() {
  const listView = useAtomValue(workflowsView)
  const refresh = useAtomRefresh(workflowsAtom)
  const triggerView = useAtomValue(triggerWorkflowView)

  const workflows = listView._tag === 'Ready' ? listView.value : []
  const listError = listView._tag === 'Error' ? listView.message : null
  const lastRunId = triggerView._tag === 'Ready' ? triggerView.value?.runId : null
  const triggerError = triggerView._tag === 'Error' ? triggerView.message : null

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Workflows</h2>
        <Button data-testid="workflows-refresh" onClick={refresh} size="sm" type="button" variant="secondary">
          Refresh
        </Button>
      </div>
      {listError !== null && <p className="text-sm text-destructive">{listError}</p>}
      {listView._tag === 'Loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
      {workflows.length === 0 && listView._tag === 'Ready' && (
        <p className="text-sm text-muted-foreground">No workflows registered.</p>
      )}
      <div className="space-y-2">
        {workflows.map(wf => (
          <WorkflowRow key={wf.id} workflow={wf} />
        ))}
      </div>
      {lastRunId !== null && (
        <p className="text-sm text-muted-foreground">
          Run started:{' '}
          <Link
            className="font-mono text-xs text-ring hover:underline"
            data-testid="last-run-link"
            to={`/workflows/runs/${lastRunId}`}
          >
            {lastRunId}
          </Link>
        </p>
      )}
      {triggerError !== null && <p className="text-sm text-destructive">{triggerError}</p>}
    </Card>
  )
}
