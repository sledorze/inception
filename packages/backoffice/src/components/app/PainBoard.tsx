import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { VirtualList } from '@app/design-system/virtual-list'
import { painAtom, painView } from '../../atoms.ts'
import { PainItemRow } from './PainItemRow.tsx'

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
            tooltipDetail="Fetches the latest open PAIN items from the EventStore."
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
          estimateSize={56}
          getKey={item => item.id}
          items={items}
          renderItem={item => <PainItemRow item={item} />}
        />
      )}
      <ErrorAlert message={error} />
    </Card>
  )
}
