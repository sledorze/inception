import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { VirtualList } from '@app/design-system/virtual-list'
import { sessionEventsAtom, sessionEventsView } from '../../atoms.ts'
import { DetailHeader } from './DetailHeader.tsx'
import { EventRow } from './EventRow.tsx'

export function SessionDetail({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const view = useAtomValue(sessionEventsView(sessionId))
  const refresh = useAtomRefresh(sessionEventsAtom(sessionId))

  const events = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null
  const loading = view.waiting

  return (
    <div className="space-y-4">
      <DetailHeader id={sessionId} loaded={events !== null} loading={loading} onBack={onBack} onRefresh={refresh} />
      {error && <p className="text-sm text-destructive">{error}</p>}
      {events !== null && events.length === 0 && <p className="text-sm text-muted-foreground">No events.</p>}
      {events !== null && (
        <VirtualList estimateSize={44} getKey={e => e.id} items={events} renderItem={e => <EventRow event={e} />} />
      )}
    </div>
  )
}
