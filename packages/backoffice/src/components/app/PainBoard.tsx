import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import Markdown from 'react-markdown'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { VirtualList } from '@app/design-system/virtual-list'
import { painAtom, painView } from '../../atoms.ts'

const inlineP = ({ children }: { children?: React.ReactNode }) => <>{children}</>

export function PainBoard() {
  const view = useAtomValue(painView)
  const refresh = useAtomRefresh(painAtom)
  const items = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null

  return (
    <Card className="p-6">
      <SectionHeader
        action={
          <Button
            data-testid="pain-refresh"
            onClick={refresh}
            size="sm"
            tooltip="Reload PAIN board"
            tooltipDetail="Fetches the latest open PAIN items from docs/PAIN.md."
            type="button"
            variant="secondary"
          >
            Refresh
          </Button>
        }
        title="PAIN Board"
      />
      {(items === null || items.length === 0) && <EmptyState message="No open PAIN items." />}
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
              <span className="rounded-sm bg-secondary px-1.5 text-xs text-secondary-foreground">{item.severity}</span>
            </div>
          )}
        />
      )}
      <ErrorAlert message={error} />
    </Card>
  )
}
