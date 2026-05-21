import * as React from 'react'
import { cn } from './utils'

interface SectionHeaderProps {
  title: string
  action?: React.ReactNode
  className?: string
}

const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(({ title, action, className }, ref) => (
  <div ref={ref} className={cn('mb-4 flex items-center justify-between border-b border-border pb-3', className)}>
    <h2 className="text-base font-semibold tracking-tight">{title}</h2>
    {action}
  </div>
))
SectionHeader.displayName = 'SectionHeader'

export { SectionHeader }
