import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { Activity, BookOpen, GitBranch, LayoutDashboard, Settings, ShieldCheck, Tag, Wrench } from 'lucide-react'
import { Button } from '@app/design-system/button'
import { AlfredLogo } from '@app/design-system/logos'
import { cn } from '@app/design-system/utils'
import { LlmStatusWidget } from './LlmStatusWidget.tsx'

interface Props {
  children: ReactNode
  onLogout: () => void
}

import { paths } from '../../routes.ts'

const NAV = [
  { icon: LayoutDashboard, label: 'Overview', to: paths.dashboard },
  { icon: Activity, label: 'Observability', to: paths.observability },
  { icon: ShieldCheck, label: 'Governance', to: paths.governance },
  { icon: GitBranch, label: 'Workflows', to: paths.workflows },
  { icon: GitBranch, label: 'Workflow Runs', to: paths.workflowRunsIndex },
  { icon: Tag, label: 'PAIN Tags', to: paths.painTags },
  { icon: Wrench, label: 'Dev tools', to: paths.devtools },
  { icon: BookOpen, label: 'Docs', to: paths.docs },
  { icon: Settings, label: 'Config', to: paths.config },
] as const

const navBase =
  'inline-flex items-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 h-9 px-3 w-auto sm:w-full sm:justify-start'
const navActive = 'bg-accent text-accent-foreground font-semibold sm:border-l-2 sm:border-ring'
const navInactive = 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'

export function AppShell({ children, onLogout }: Props) {
  const location = useLocation()
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true })
  }, [location.pathname])

  return (
    <div className="flex h-screen flex-col bg-background text-foreground sm:flex-row">
      <a
        className="fixed left-2 top-2 z-50 -translate-y-16 rounded-md bg-card px-3 py-2 text-sm ring-2 ring-ring transition-transform focus:translate-y-0"
        href="#main"
      >
        Skip to content
      </a>
      <aside className="flex shrink-0 flex-col border-b border-border shadow-sm sm:h-screen sm:w-56 sm:border-b-0 sm:border-r">
        <div className="flex items-center justify-between px-4 py-4">
          <div className="flex items-center gap-2">
            <AlfredLogo size={26} />
            <h1 className="text-sm font-semibold tracking-tight text-foreground sm:text-base">Alfred</h1>
          </div>
          <Button
            data-testid="logout"
            onClick={onLogout}
            size="sm"
            tooltip="Sign out"
            tooltipDetail="Ends your current session and returns to the login screen."
            tooltipSide="right"
            type="button"
            variant="ghost"
          >
            Sign out
          </Button>
        </div>
        <nav
          aria-label="Sections"
          className="flex gap-1 overflow-x-auto px-2 pb-2 sm:flex-col sm:overflow-visible sm:py-1"
        >
          {NAV.map(s => {
            const Icon = s.icon
            return (
              <NavLink
                key={s.to}
                to={s.to}
                className={({ isActive }) => cn(navBase, isActive ? navActive : navInactive)}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {s.label}
              </NavLink>
            )
          })}
        </nav>
        <LlmStatusWidget />
      </aside>
      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8" id="main" ref={mainRef} tabIndex={-1}>
        <div className="w-full">{children}</div>
      </main>
    </div>
  )
}
