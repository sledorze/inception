import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { sessionEventsAtom, sessionEventsView } from '../../atoms.ts'
import { WorkflowStepRow } from './WorkflowStepRow.tsx'
import { WorkflowStepStatusBadge } from './WorkflowStepStatusBadge.tsx'
import { buildRunView } from './workflowRunView.ts'

export function WorkflowRunDetail() {
  const { runId } = useParams<{ runId: string }>()
  const navigate = useNavigate()
  const effectiveId = runId ?? ''
  const view = useAtomValue(sessionEventsView(effectiveId))
  const refresh = useAtomRefresh(sessionEventsAtom(effectiveId))

  useEffect(() => {
    if (runId !== undefined) {
      refresh()
    }
  }, [runId])

  if (runId === undefined) {
    return null
  }

  const loading = view.waiting
  const events = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null
  const run = events !== null ? buildRunView(runId, events) : null

  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center gap-2">
        <Button className="text-ring" onClick={() => navigate('/workflows')} size="sm" type="button" variant="ghost">
          ← Back
        </Button>
        <span className="flex-1 break-all font-mono text-xs text-muted-foreground">{runId}</span>
        <Button disabled={loading} onClick={refresh} size="sm" type="button" variant="secondary">
          {loading ?
            'Loading…'
          : events === null ?
            'Load'
          : 'Refresh'}
        </Button>
      </div>

      {run !== null && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <span className="font-mono text-sm font-medium">{run.workflowId || runId}</span>
          <WorkflowStepStatusBadge status={run.status} />
          {run.durationMs !== undefined && (
            <span className="text-xs text-muted-foreground">Total: {run.durationMs} ms</span>
          )}
          <span className="text-xs text-muted-foreground">{run.steps.length} steps</span>
          {run.error !== undefined && <p className="mt-1 w-full text-xs text-destructive">{run.error}</p>}
        </div>
      )}

      {error !== null && <p className="text-sm text-destructive">{error}</p>}

      {run !== null && run.steps.length === 0 && events !== null && events.length > 0 && (
        <p className="text-sm text-muted-foreground">Run started — waiting for step events…</p>
      )}
      {run !== null && run.steps.length === 0 && events !== null && events.length === 0 && (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      )}

      {run !== null && run.steps.length > 0 && (
        <div className="space-y-2">
          {run.steps.map((step, i) => (
            <WorkflowStepRow index={i} key={step.stepId} step={step} />
          ))}
        </div>
      )}
    </Card>
  )
}
