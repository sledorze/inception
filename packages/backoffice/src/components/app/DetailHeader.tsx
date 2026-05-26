import { Button } from '@app/design-system/button'

interface DetailHeaderProps {
  readonly id: string
  readonly onBack: () => void
  readonly onRefresh: () => void
  readonly loading: boolean
  readonly loaded: boolean
}

export function DetailHeader({ id, onBack, onRefresh, loading, loaded }: DetailHeaderProps) {
  return (
    <div className="flex items-center gap-2">
      <Button className="text-ring" onClick={onBack} size="sm" type="button" variant="ghost">
        ← Back
      </Button>
      <span className="flex-1 break-all font-mono text-xs text-muted-foreground">{id}</span>
      <Button disabled={loading} onClick={onRefresh} size="sm" type="button" variant="secondary">
        {loading ?
          'Loading…'
        : loaded ?
          'Refresh'
        : 'Load'}
      </Button>
    </div>
  )
}
