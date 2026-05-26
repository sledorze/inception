/**
 * Architect's overview dashboard.
 *
 * One screen to orient a newcomer (or returning architect) to the system's
 * live state. Each card covers one subject: health, friction, governance,
 * workflows, and current work. Hints explain *what* each section is; links
 * let you dive in.
 *
 * Re-uses existing atoms — no new API calls, no new server routes.
 */
import { Link } from 'react-router'
import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { cn } from '@app/design-system/utils'
import {
  documentEditsAtom,
  documentEditsView,
  metricsAtom,
  metricsView,
  painView,
  proposalsView,
  triggerWorkflowAtom,
  triggerWorkflowView,
  workView,
  workflowsAtom,
  workflowsView,
} from '../../atoms.ts'
import type { WorkflowSummary } from '../../atoms.ts'
import { paths } from '../../routes.ts'

// ─── small building blocks ────────────────────────────────────────────────────

const Hint = ({ children }: { children: string }) => <p className="mb-3 text-xs text-muted-foreground">{children}</p>

const Stat = ({ label, value, alert }: { label: string; value: number | string; alert?: boolean }) => (
  <div className="flex items-baseline gap-1.5">
    <span className={cn('font-mono text-lg font-semibold tabular-nums', alert && 'text-destructive')}>{value}</span>
    <span className="text-xs text-muted-foreground">{label}</span>
  </div>
)

const DiveLink = ({ to, label = 'View →' }: { to: string; label?: string }) => (
  <Link className="mt-3 block text-xs font-medium text-ring hover:underline" to={to}>
    {label}
  </Link>
)

const SectionCard = ({
  title,
  children,
  className,
}: {
  title: string
  children: React.ReactNode
  className?: string
}) => (
  <Card className={cn('flex flex-col space-y-1 p-5', className)}>
    <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h2>
    {children}
  </Card>
)

// ─── subject cards ────────────────────────────────────────────────────────────

const HealthCard = () => {
  const view = useAtomValue(metricsView)
  const refresh = useAtomRefresh(metricsAtom)
  const h = view._tag === 'Ready' ? view.value : null

  return (
    <SectionCard title="Loop Health">
      <Hint>Total events persisted, open friction points (PAIN), and TODO progress in the active phase.</Hint>
      {h ?
        <div className="grid grid-cols-2 gap-2">
          <Stat label="events" value={h.eventCount} />
          <Stat label="PAIN open" value={h.openPainItems} alert={h.openPainItems > 0} />
          <Stat label="PAIN archived" value={h.archivedPainItems} />
          <Stat label="TODO open" value={h.openTodoItems} alert={h.openTodoItems > 0} />
          <Stat label="TODO done" value={h.doneTodoItems} />
        </div>
      : <p className="text-xs text-muted-foreground">{view._tag === 'Error' ? view.message : 'Loading…'}</p>}
      <div className="mt-2 flex items-center justify-between">
        <DiveLink to={paths.observability} label="View observability →" />
        <Button onClick={refresh} size="sm" type="button" variant="ghost">
          ↻
        </Button>
      </div>
    </SectionCard>
  )
}

const PainCard = () => {
  const view = useAtomValue(painView)
  const items = view._tag === 'Ready' ? view.value : []
  const blockers = items.filter(p => p.severity === 'blocks work')
  const slows = items.filter(p => p.severity !== 'blocks work' && p.severity !== 'annoys')

  return (
    <SectionCard title="Open PAIN">
      <Hint>
        Friction points logged during development. Severity: "blocks work" (P1) → stop immediately; "slows" → next
        review session; "annoys" → batch.
      </Hint>
      {view._tag === 'Loading' && <p className="text-xs text-muted-foreground">Loading…</p>}
      {view._tag === 'Error' && <p className="text-xs text-destructive">{view.message}</p>}
      {view._tag === 'Ready' && items.length === 0 && (
        <p className="text-xs text-muted-foreground">No open PAIN items — all friction resolved.</p>
      )}
      {blockers.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-destructive">Blocking ({blockers.length})</p>
          <ul className="mt-1 space-y-0.5">
            {blockers.slice(0, 3).map(p => (
              <li className="truncate text-xs" key={p.id}>
                <span className="font-mono text-destructive">{p.id}</span> {p.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      {slows.length > 0 && (
        <div className="mt-2">
          <p className="text-xs font-medium text-warning">Slowing ({slows.length})</p>
          <ul className="mt-1 space-y-0.5">
            {slows.slice(0, 3).map(p => (
              <li className="truncate text-xs" key={p.id}>
                <span className="font-mono">{p.id}</span> {p.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.filter(p => p.severity === 'annoys').length > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">
          +{items.filter(p => p.severity === 'annoys').length} annoys
        </p>
      )}
      <DiveLink to={paths.observability} label="View all in observability →" />
    </SectionCard>
  )
}

const GovernanceCard = () => {
  const proposalsView_ = useAtomValue(proposalsView)
  const editsView = useAtomValue(documentEditsView)
  const refresh = useAtomRefresh(documentEditsAtom)

  const proposals = proposalsView_._tag === 'Ready' ? proposalsView_.value : []
  const edits = editsView._tag === 'Ready' ? editsView.value : []

  return (
    <SectionCard title="Governance">
      <Hint>
        Capability proposals submitted by Georges (require admin promotion). Working-method edits from the S4 idle loop
        (require approve / reject).
      </Hint>
      <div className="grid grid-cols-2 gap-2">
        <Stat label="pending proposals" value={proposals.length} alert={proposals.length > 0} />
        <Stat label="pending edits" value={edits.length} alert={edits.length > 0} />
      </div>
      {(proposalsView_._tag === 'Error' || editsView._tag === 'Error') && (
        <p className="text-xs text-destructive">
          {proposalsView_._tag === 'Error' ?
            proposalsView_.message
          : editsView._tag === 'Error' ?
            editsView.message
          : ''}
        </p>
      )}
      <div className="mt-2 flex items-center justify-between">
        <DiveLink to={paths.governance} label="Review in governance →" />
        <Button onClick={refresh} size="sm" type="button" variant="ghost">
          ↻
        </Button>
      </div>
    </SectionCard>
  )
}

const WorkflowsCard = () => {
  const listView = useAtomValue(workflowsView)
  const refresh = useAtomRefresh(workflowsAtom)
  const trigger = useAtomSet(triggerWorkflowAtom)
  const triggerView = useAtomValue(triggerWorkflowView)
  const workflows = listView._tag === 'Ready' ? listView.value : []

  return (
    <SectionCard title="Workflows">
      <Hint>
        Registered agentic workflows that can be triggered manually. The L1 workflow runs AUTO checks (format
        validation, open-PAIN count), surfaces HYBRID clues, then a JUDGEMENT agent reviews archive quality.
      </Hint>
      {listView._tag === 'Loading' && <p className="text-xs text-muted-foreground">Loading…</p>}
      {listView._tag === 'Error' && <p className="text-xs text-destructive">{listView.message}</p>}
      {workflows.map((wf: WorkflowSummary) => (
        <div className="flex items-center justify-between gap-2" key={wf.id}>
          <span className="truncate text-sm">{wf.name}</span>
          <Button
            data-testid={`dashboard-trigger-workflow-${wf.id}`}
            disabled={triggerView.waiting}
            onClick={() => trigger(wf.id)}
            size="sm"
            tooltip={`Trigger ${wf.name}`}
            tooltipDetail="Emits WorkflowRunRequested and starts the agentic run in the background."
            type="button"
            variant="secondary"
          >
            {triggerView.waiting ? 'Running…' : 'Run'}
          </Button>
        </div>
      ))}
      {triggerView._tag === 'Ready' && (
        <p className="text-xs text-muted-foreground">
          Run started: <span className="font-mono">{triggerView.value.runId}</span>
        </p>
      )}
      {triggerView._tag === 'Error' && <p className="text-xs text-destructive">{triggerView.message}</p>}
      <div className="mt-2 flex items-center justify-between">
        <DiveLink to={paths.workflows} label="View all workflows →" />
        <Button onClick={refresh} size="sm" type="button" variant="ghost">
          ↻
        </Button>
      </div>
    </SectionCard>
  )
}

const CurrentWorkCard = () => {
  const view = useAtomValue(workView)
  const inProgress = view._tag === 'Ready' ? view.value.filter(t => t.status === 'in-progress') : []
  const next = view._tag === 'Ready' ? view.value.filter(t => t.status === 'todo') : []

  return (
    <SectionCard title="Current Work">
      <Hint>
        In-progress and next-up TODO items from the active phase. Sourced from docs/TODO.md — represents what's actively
        being built.
      </Hint>
      {view._tag === 'Loading' && <p className="text-xs text-muted-foreground">Loading…</p>}
      {view._tag === 'Error' && <p className="text-xs text-destructive">{view.message}</p>}
      {inProgress.length > 0 && (
        <div>
          <p className="text-xs font-medium text-ring">In progress ({inProgress.length})</p>
          <ul className="mt-1 space-y-0.5">
            {inProgress.slice(0, 4).map(t => (
              <li className="truncate text-xs" key={t.id}>
                <span className="font-mono text-muted-foreground">{t.id}</span> {t.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      {next.length > 0 && (
        <div className="mt-2">
          <p className="text-xs text-muted-foreground">Next up ({next.length})</p>
          <ul className="mt-1 space-y-0.5">
            {next.slice(0, 3).map(t => (
              <li className="truncate text-xs" key={t.id}>
                <span className="font-mono text-muted-foreground">{t.id}</span> {t.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      {view._tag === 'Ready' && inProgress.length === 0 && next.length === 0 && (
        <p className="text-xs text-muted-foreground">No active work items — check TODO.md for the next phase.</p>
      )}
      <DiveLink to={paths.observability} label="View full work board →" />
    </SectionCard>
  )
}

// ─── page ─────────────────────────────────────────────────────────────────────

export function Dashboard() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">System Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Live snapshot of the AI-Native Factory. Each card is a subject — click "View →" to drill in.
        </p>
      </div>

      {/* 3-column on wide screens; 1-column on mobile */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <HealthCard />
        <PainCard />
        <GovernanceCard />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <WorkflowsCard />
        <CurrentWorkCard />
      </div>
    </div>
  )
}
