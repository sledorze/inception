import * as RadixTabs from '@radix-ui/react-tabs'
import { cn } from './utils.ts'

export const Tabs = RadixTabs.Root

export function TabList({ className, ...props }: RadixTabs.TabsListProps) {
  return <RadixTabs.List className={cn('flex gap-1 border-b border-border', className)} {...props} />
}

export function Tab({ className, ...props }: RadixTabs.TabsTriggerProps) {
  return (
    <RadixTabs.Trigger
      className={cn(
        '-mb-px rounded-t-md border border-b-0 px-4 py-2 text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'border-transparent text-muted-foreground hover:text-foreground',
        'data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export function TabPanel({ className, ...props }: RadixTabs.TabsContentProps) {
  return <RadixTabs.Content className={cn('pt-4 focus-visible:outline-none', className)} {...props} />
}
