import * as React from 'react'
import { cn } from './utils'

interface ErrorAlertProps {
  message: string | null | undefined
  className?: string
}

const ErrorAlert = React.forwardRef<HTMLParagraphElement, ErrorAlertProps>(({ message, className }, ref) => {
  if (!message) {
    return null
  }
  return (
    <p ref={ref} className={cn('text-sm text-destructive', className)} role="alert">
      {message}
    </p>
  )
})
ErrorAlert.displayName = 'ErrorAlert'

export { ErrorAlert }
