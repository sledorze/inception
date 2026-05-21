import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { VirtualList } from '@app/design-system/virtual-list'
import { patternsAtom, patternsView } from '../../atoms.ts'

export function Patterns() {
  const view = useAtomValue(patternsView)
  const refresh = useAtomRefresh(patternsAtom)
  const patterns = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold tracking-tight">Rejection Patterns</h3>
        <Button onClick={refresh} size="sm" type="button" variant="secondary">
          Refresh
        </Button>
      </div>
      <ErrorAlert message={error} />
      {patterns !== null && patterns.length === 0 && <EmptyState message="No patterns yet." />}
      {patterns !== null && patterns.length > 0 && (
        <VirtualList
          estimateSize={52}
          getKey={(p, i) => p.key || i}
          items={patterns}
          renderItem={p => (
            <div className="border-b border-border py-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono">{p.key || '(empty)'}</span>
                <span className="rounded-sm bg-muted px-1.5 font-semibold">{p.count}×</span>
              </div>
              <p className="text-muted-foreground">
                {p.firstSeen.slice(0, 10)} – {p.lastSeen.slice(0, 10)}
              </p>
            </div>
          )}
        />
      )}
    </div>
  )
}
