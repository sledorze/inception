import { Spinner } from '@app/design-system/spinner'
import { cn } from '@app/design-system/utils'
import type { WorkflowRunSummary } from '../../atoms.ts'

const STATUS_CLASSES: Record<WorkflowRunSummary['status'], string> = {
  cancelled: 'bg-muted text-muted-foreground',
  completed: 'bg-success text-foreground',
  failed: 'bg-destructive text-destructive-foreground',
  running: 'bg-primary text-primary-foreground',
}

export function WorkflowRunRow({ run }: { run: WorkflowRunSummary }) {
  return (
    <div className="rounded-md border border-border bg-card px-4 py-3 transition-colors hover:bg-muted/40">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs text-foreground">{run.runId}</p>
          <p className="text-xs text-muted-foreground">
            {run.workflowId} · v{run.version} · {new Date(run.startedAt).toLocaleString()}
          </p>
        </div>
        <span
          className={cn(
            'flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
            STATUS_CLASSES[run.status],
          )}
        >
          {run.status === 'running' && <Spinner className="size-3" />}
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
