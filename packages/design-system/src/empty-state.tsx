import * as React from 'react'
import { cn } from './utils'

interface EmptyStateProps {
  message: string
  className?: string
}

const EmptyState = React.forwardRef<HTMLParagraphElement, EmptyStateProps>(({ message, className }, ref) => (
  <p ref={ref} className={cn('text-sm text-muted-foreground', className)}>
    {message}
  </p>
))
EmptyState.displayName = 'EmptyState'

export { EmptyState }
