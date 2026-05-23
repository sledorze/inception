import { useState } from 'react'
import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import Markdown from 'react-markdown'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { Select } from '@app/design-system/select'
import { cn } from '@app/design-system/utils'
import { workAtom, workView } from '../../atoms.ts'
import { WorkBoardExpandedRow } from './WorkBoardExpandedRow.tsx'

type StatusFilter = 'all' | 'todo' | 'in-progress' | 'done' | 'blocked' | 'parked'
type SortKey = 'id-asc' | 'id-desc' | 'status'

const inlineP = ({ children }: { children?: React.ReactNode }) => <>{children}</>

const STATUS_COLOR: Record<string, string> = {
  blocked: 'bg-destructive/20 text-destructive',
  done: 'bg-success/20 text-success',
  'in-progress': 'bg-primary/20 text-primary',
  parked: 'bg-muted text-muted-foreground',
  todo: 'bg-secondary text-secondary-foreground',
}

const STATUS_OPTIONS: readonly StatusFilter[] = ['all', 'todo', 'in-progress', 'done', 'blocked', 'parked'] as const

export function WorkBoard() {
  const view = useAtomValue(workView)
  const refresh = useAtomRefresh(workAtom)
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [sort, setSort] = useState<SortKey>('id-asc')
  const [expanded, setExpanded] = useState<string | null>(null)

  const allItems = view._tag === 'Ready' ? view.value : null
  const filtered =
    allItems === null ? null
    : filter === 'all' ? allItems
    : allItems.filter(i => i.status === filter)
  const sorted =
    filtered === null ? null : (
      [...filtered].sort((a, b) => {
        if (sort === 'id-desc') {
          return b.id.localeCompare(a.id)
        }
        if (sort === 'status') {
          return a.status.localeCompare(b.status) || a.id.localeCompare(b.id)
        }
        return a.id.localeCompare(b.id)
      })
    )

  return (
    <Card className="p-6">
      <SectionHeader
        action={
          <div className="flex items-center gap-2">
            <Select
              aria-label="Sort"
              className="h-9 w-auto px-2 py-1 text-xs"
              data-testid="work-sort"
              onChange={e => setSort(e.target.value as SortKey)}
              value={sort}
            >
              <option value="id-asc">ID ↑</option>
              <option value="id-desc">ID ↓</option>
              <option value="status">Status</option>
            </Select>
            <Button
              data-testid="work-refresh"
              onClick={refresh}
              size="sm"
              tooltip="Reload work board"
              tooltipDetail="Fetches the latest TODO items from the event store."
              type="button"
              variant="secondary"
            >
              Refresh
            </Button>
          </div>
        }
        title="Work Board (TODO)"
      />

      <div aria-label="Status filter" className="mb-3 flex flex-wrap gap-1">
        {STATUS_OPTIONS.map(s => (
          <Button
            aria-pressed={filter === s}
            className={cn('h-7 rounded-full px-2.5 text-xs font-medium')}
            data-testid={`work-filter-${s}`}
            key={s}
            onClick={() => setFilter(s)}
            size="sm"
            type="button"
            variant={filter === s ? 'default' : 'secondary'}
          >
            {s}
          </Button>
        ))}
      </div>

      {sorted === null && <EmptyState message="No TODO items loaded." />}
      {sorted !== null && sorted.length === 0 && <EmptyState message="No TODO items match the filter." />}
      {sorted !== null &&
        sorted.length > 0 &&
        sorted.map(item => (
          <div className="border-b border-border" key={item.id}>
            <Button
              className="flex h-auto w-full justify-start gap-2 rounded-none border-0 px-0 py-3 text-left text-sm"
              data-testid={`work-row-${item.id}`}
              onClick={() => setExpanded(expanded === item.id ? null : item.id)}
              type="button"
              variant="ghost"
            >
              <span className="font-mono font-medium">{item.id}</span>
              <span className="flex-1">
                <Markdown components={{ p: inlineP }}>{item.title}</Markdown>
              </span>
              <span
                className={cn(
                  'rounded-sm px-1.5 text-xs',
                  STATUS_COLOR[item.status] ?? 'bg-secondary text-secondary-foreground',
                )}
              >
                {item.status}
              </span>
              <span className="text-muted-foreground">{expanded === item.id ? '▲' : '▼'}</span>
            </Button>
            {expanded === item.id && <WorkBoardExpandedRow id={item.id} title={item.title} />}
          </div>
        ))}
      <ErrorAlert message={view._tag === 'Error' ? view.message : null} />
    </Card>
  )
}
