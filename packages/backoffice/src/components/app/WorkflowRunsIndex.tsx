import { useMemo } from 'react'
import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Link } from 'react-router'
import { useRouteMatch } from '@app/router/react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { Select } from '@app/design-system/select'
import { cn } from '@app/design-system/utils'
import type { WorkflowRunSummary } from '../../atoms.ts'
import { workflowRunsAtom, workflowRunsView } from '../../atoms.ts'
import { href, workflowRunsIndex, type RunsFilter } from '../../routes.ts'
import { WorkflowRunRow } from './WorkflowRunRow.tsx'

type StatusFilter = NonNullable<RunsFilter['status']>
const STATUS_OPTIONS: StatusFilter[] = ['all', 'running', 'completed', 'failed', 'cancelled']

const DEFAULTS: Required<RunsFilter> = { order: 'newest', status: 'all', workflow: 'all' }

function applyFilters(runs: readonly WorkflowRunSummary[], filter: RunsFilter): WorkflowRunSummary[] {
  const workflow = filter.workflow ?? 'all'
  const status = filter.status ?? 'all'
  const order = filter.order ?? 'newest'
  return [...runs]
    .filter(r => {
      if (status !== 'all' && r.status !== status) {
        return false
      }
      if (workflow !== 'all' && r.workflowId !== workflow) {
        return false
      }
      return true
    })
    .sort((a, b) => {
      const diff =
        a.startedAt < b.startedAt ? -1
        : a.startedAt > b.startedAt ? 1
        : 0
      return order === 'newest' ? -diff : diff
    })
}

export function WorkflowRunsIndex() {
  const view = useAtomValue(workflowRunsView)
  const refresh = useAtomRefresh(workflowRunsAtom)

  const [filter, setFilter] = useRouteMatch(workflowRunsIndex, DEFAULTS)

  const runs = view._tag === 'Ready' ? view.value : []
  const error = view._tag === 'Error' ? view.message : null

  const workflowIds = useMemo(() => ['all', ...[...new Set(runs.map(r => r.workflowId))].sort()], [runs])

  const visible = applyFilters(runs, filter)

  const workflow = filter.workflow ?? 'all'
  const status = filter.status ?? 'all'
  const order = filter.order ?? 'newest'

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Workflow Runs</h2>
        <Button data-testid="workflow-runs-refresh" onClick={refresh} size="sm" type="button" variant="secondary">
          Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          aria-label="Workflow"
          className="h-8 w-56 text-xs"
          onChange={e => setFilter({ workflow: e.target.value === 'all' ? undefined : e.target.value })}
          value={workflow}
        >
          {workflowIds.map(id => (
            <option key={id} value={id}>
              {id === 'all' ? 'All workflows' : id}
            </option>
          ))}
        </Select>
        <Button
          className="h-8 px-2.5 text-xs"
          onClick={() => setFilter({ order: order === 'newest' ? 'oldest' : undefined })}
          size="sm"
          type="button"
          variant="secondary"
        >
          {order === 'newest' ? '↓ Newest first' : '↑ Oldest first'}
        </Button>
      </div>

      <div className="flex flex-wrap gap-1">
        {STATUS_OPTIONS.map(s => (
          <Button
            aria-pressed={status === s}
            className={cn('h-7 rounded-full px-2.5 text-xs font-medium')}
            key={s}
            onClick={() => setFilter({ status: s === 'all' ? undefined : s })}
            size="sm"
            type="button"
            variant={status === s ? 'default' : 'secondary'}
          >
            {s}
          </Button>
        ))}
      </div>

      {error !== null && <p className="text-sm text-destructive">{error}</p>}
      {view._tag === 'Loading' && <p className="text-sm text-muted-foreground">Loading…</p>}
      {view._tag === 'Ready' && runs.length === 0 && (
        <p className="text-sm text-muted-foreground">No workflow runs recorded yet.</p>
      )}
      {view._tag === 'Ready' && runs.length > 0 && visible.length === 0 && (
        <p className="text-sm text-muted-foreground">No runs match the current filter.</p>
      )}

      <div className="space-y-2">
        {visible.map(run => (
          <Link className="block" key={run.runId} to={href.workflowRunDetail({ runId: run.runId })}>
            <WorkflowRunRow run={run} />
          </Link>
        ))}
      </div>
    </Card>
  )
}
