import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import Markdown from 'react-markdown'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { VirtualList } from '@app/design-system/virtual-list'
import { workAtom, workView } from '../../atoms.ts'

const inlineP = ({ children }: { children?: React.ReactNode }) => <>{children}</>

const STATUS_COLOR: Record<string, string> = {
  blocked: 'bg-destructive/20 text-destructive',
  done: 'bg-success/20 text-success',
  'in-progress': 'bg-primary/20 text-primary',
  parked: 'bg-muted text-muted-foreground',
  todo: 'bg-secondary text-secondary-foreground',
}

export function WorkBoard() {
  const view = useAtomValue(workView)
  const refresh = useAtomRefresh(workAtom)
  const items = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null

  return (
    <Card className="p-6">
      <SectionHeader
        action={
          <Button
            data-testid="work-refresh"
            onClick={refresh}
            size="sm"
            tooltip="Reload work board"
            tooltipDetail="Fetches the latest TODO items from docs/TODO.md."
            type="button"
            variant="secondary"
          >
            Refresh
          </Button>
        }
        title="Work Board (TODO)"
      />
      {(items === null || items.length === 0) && <EmptyState message="No TODO items loaded." />}
      {items !== null && (
        <VirtualList
          estimateSize={48}
          getKey={item => item.id}
          items={items}
          renderItem={item => (
            <div className="flex items-start gap-2 border-b border-border py-3 text-sm">
              <span className="font-mono font-medium">{item.id}</span>
              <span className="flex-1">
                <Markdown components={{ p: inlineP }}>{item.title}</Markdown>
              </span>
              <span
                className={`rounded-sm px-1.5 text-xs ${STATUS_COLOR[item.status] ?? 'bg-secondary text-secondary-foreground'}`}
              >
                {item.status}
              </span>
            </div>
          )}
        />
      )}
      <ErrorAlert message={error} />
    </Card>
  )
}
