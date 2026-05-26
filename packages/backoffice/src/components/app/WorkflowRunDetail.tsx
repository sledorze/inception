import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { useRouteMatch } from '@app/router/react'
import { Card } from '@app/design-system/card'
import { sessionEventsAtom, sessionEventsView } from '../../atoms.ts'
import { paths, workflowRunDetail } from '../../routes.ts'
import { DetailHeader } from './DetailHeader.tsx'
import { WorkflowStepRow } from './WorkflowStepRow.tsx'
import { WorkflowStepStatusBadge } from './WorkflowStepStatusBadge.tsx'
import { buildRunView } from './workflowRunView.ts'

export function WorkflowRunDetail() {
  const [{ runId }] = useRouteMatch(workflowRunDetail, { runId: '' })
  const navigate = useNavigate()
  const effectiveId = runId
  const view = useAtomValue(sessionEventsView(effectiveId))
  const refresh = useAtomRefresh(sessionEventsAtom(effectiveId))

  useEffect(() => {
    if (runId !== '') {
      refresh()
    }
  }, [runId])

  if (runId === '') {
    return null
  }

  const loading = view.waiting
  const events = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null
  const run = events !== null ? buildRunView(runId, events) : null

  return (
    <Card className="p-6">
      <div className="mb-4">
        <DetailHeader
          id={runId}
          loaded={events !== null}
          loading={loading}
          onBack={() => navigate(paths.workflows)}
          onRefresh={refresh}
        />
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
