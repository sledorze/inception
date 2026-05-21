import * as React from 'react'
import * as RadixTooltip from '@radix-ui/react-tooltip'

import { cn } from './utils'

export const TooltipProvider = RadixTooltip.Provider

interface TooltipProps {
  short: string
  long?: string | undefined
  side?: 'top' | 'bottom' | 'left' | 'right' | undefined
  children: React.ReactElement
}

export function Tooltip({ short, long, side = 'bottom', children }: TooltipProps) {
  const [expanded, setExpanded] = React.useState(false)
  const expandTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined)

  const onContentEnter = () => {
    if (long) {
      expandTimer.current = setTimeout(() => setExpanded(true), 2000)
    }
  }

  const onContentLeave = () => {
    clearTimeout(expandTimer.current)
    setExpanded(false)
  }

  return (
    <RadixTooltip.Root
      onOpenChange={open => {
        if (!open) {
          clearTimeout(expandTimer.current)
          setExpanded(false)
        }
      }}
    >
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          className={cn(
            'z-50 max-w-xs rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md',
            'origin-[var(--radix-tooltip-content-transform-origin)]',
            'transition-opacity duration-150 data-[state=closed]:opacity-0 data-[state=delayed-open]:opacity-100',
          )}
          side={side}
          sideOffset={6}
          onMouseEnter={onContentEnter}
          onMouseLeave={onContentLeave}
        >
          <p className="font-medium text-popover-foreground">{short}</p>
          {expanded && long && <p className="mt-1.5 border-t border-border pt-1.5 text-muted-foreground">{long}</p>}
          <RadixTooltip.Arrow className="fill-border" />
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  )
}
