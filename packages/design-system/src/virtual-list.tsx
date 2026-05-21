import * as React from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

import { cn } from './utils'

interface VirtualListProps<T> {
  items: readonly T[]
  renderItem: (item: T, index: number) => React.ReactNode
  /** Rough row height used for initial layout — actual heights are measured. Default 48. */
  estimateSize?: number
  /** Stable key for each item — falls back to index. */
  getKey?: (item: T, index: number) => string | number
  /** Scroll container className. Override `max-h-*` here if needed. */
  className?: string
  overscan?: number
}

export function VirtualList<T>({
  items,
  renderItem,
  estimateSize = 48,
  getKey,
  className,
  overscan = 5,
}: VirtualListProps<T>) {
  const parentRef = React.useRef<HTMLDivElement>(null)

  const virtualizer = useVirtualizer({
    count: items.length,
    estimateSize: () => estimateSize,
    getScrollElement: () => parentRef.current,
    overscan,
  })

  if (items.length === 0) {
    return null
  }

  return (
    <div ref={parentRef} className={cn('max-h-[480px] overflow-y-auto', className)}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map(vRow => {
          const item = items[vRow.index]
          if (item === undefined) {
            return null
          }
          return (
            <div
              key={getKey ? getKey(item, vRow.index) : vRow.key}
              ref={virtualizer.measureElement}
              data-index={vRow.index}
              style={{ left: 0, position: 'absolute', top: 0, transform: `translateY(${vRow.start}px)`, width: '100%' }}
            >
              {renderItem(item, vRow.index)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
