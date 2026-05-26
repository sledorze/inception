import { Spinner } from '@app/design-system/spinner'
import { cn } from '@app/design-system/utils'

const STATUS_STYLES: Record<string, string> = {
  awaiting: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-400',
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  failed: 'bg-destructive/15 text-destructive',
  running: 'bg-primary/15 text-primary',
}

const STATUS_ICON: Record<string, string> = {
  awaiting: '⏳',
  completed: '✓',
  failed: '✗',
}

export function WorkflowStepStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium',
        STATUS_STYLES[status] ?? 'bg-muted text-muted-foreground',
      )}
    >
      {status === 'running' ?
        <Spinner className="size-3" />
      : (STATUS_ICON[status] ?? '?')}
      {status}
    </span>
  )
}
