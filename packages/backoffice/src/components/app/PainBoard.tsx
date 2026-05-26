import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import Markdown from 'react-markdown'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { VirtualList } from '@app/design-system/virtual-list'
import type { PainItem } from '../../atoms.ts'
import { painAtom, painView } from '../../atoms.ts'

const inlineP = ({ children }: { children?: React.ReactNode }) => <>{children}</>

function PainItemRow({ item }: { item: PainItem }) {
  const [expanded, setExpanded] = useState(false)
  const hasDetail = item.symptom !== undefined || item.candidateFix !== undefined

  return (
    <div className="border-b border-border py-3 text-sm">
      <div
        className={hasDetail ? 'flex cursor-pointer items-start gap-2' : 'flex items-start gap-2'}
        onClick={() => {
          if (hasDetail) {
            setExpanded(e => !e)
          }
        }}
        role={hasDetail ? 'button' : undefined}
        tabIndex={hasDetail ? 0 : undefined}
        onKeyDown={e => {
          if (hasDetail && (e.key === 'Enter' || e.key === ' ')) {
            setExpanded(x => !x)
          }
        }}
      >
        {hasDetail && <span className="mt-0.5 shrink-0 text-muted-foreground">{expanded ? '▾' : '▸'}</span>}
        <span className="w-48 shrink-0 font-mono font-medium">{item.id}</span>
        <span className="flex-1">
          <Markdown components={{ p: inlineP }}>{item.title}</Markdown>
        </span>
        <span className="shrink-0 rounded-sm bg-secondary px-1.5 text-xs text-secondary-foreground">
          {item.severity}
        </span>
        {item.openedBy !== undefined && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.openedBy}</span>
        )}
      </div>

      {expanded && (
        <div className="ml-5 mt-2 space-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs">
          {item.symptom !== undefined && (
            <div>
              <span className="font-semibold text-foreground">Symptom</span>
              <p className="mt-0.5 text-muted-foreground">{item.symptom}</p>
            </div>
          )}
          {item.candidateFix !== undefined && (
            <div>
              <span className="font-semibold text-foreground">Candidate fix</span>
              <p className="mt-0.5 text-muted-foreground">{item.candidateFix}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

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
