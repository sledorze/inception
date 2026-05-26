import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { useNavigate, useParams } from 'react-router'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@app/design-system/collapsible'
import { cn } from '@app/design-system/utils'
import type { SessionEvent } from '../../hooks/admin.ts'
import { sessionEventsAtom, sessionEventsView } from '../../atoms.ts'

// ── Step model derived from raw events ──────────────────────────────────────

interface StepView {
  stepId: string
  stepType: string
  startedAt: string
  status: 'running' | 'completed' | 'failed' | 'awaiting'
  durationMs?: number
  error?: string
  clues: Array<{ clueId: string; snapshot: unknown }>
  judgements: Array<{ judgeActor: string; verdict: string }>
}

interface RunView {
  runId: string
  workflowId: string
  status: 'running' | 'completed' | 'failed'
  durationMs?: number
  error?: string
  steps: StepView[]
}

function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined
}

function buildRunView(runId: string, events: readonly SessionEvent[]): RunView {
  const stepMap = new Map<string, StepView>()
  let workflowId = ''
  let runStatus: RunView['status'] = 'running'
  let runDurationMs: number | undefined
  let runError: string | undefined

  for (const e of events) {
    const p = asRecord(e.payload)
    switch (e.kind) {
      case 'WorkflowRunStarted':
        workflowId = asString(p['workflowId'])
        break

      case 'WorkflowRunCompleted':
        runStatus = 'completed'
        runDurationMs = asNumber(p['durationMs'])
        break

      case 'WorkflowRunFailed':
        runStatus = 'failed'
        runDurationMs = asNumber(p['durationMs'])
        runError = asString(p['error'])
        break

      case 'WorkflowStepStarted': {
        const stepId = asString(p['stepId'])
        if (stepId) {
          stepMap.set(stepId, {
            clues: [],
            judgements: [],
            startedAt: e.occurredAt,
            status: 'running',
            stepId,
            stepType: asString(p['stepType']),
          })
        }
        break
      }

      case 'WorkflowStepCompleted': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.status = 'completed'
          const ms = asNumber(p['durationMs'])
          if (ms !== undefined) {
            step.durationMs = ms
          }
        }
        break
      }

      case 'WorkflowStepFailed': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.status = 'failed'
          const ms = asNumber(p['durationMs'])
          if (ms !== undefined) {
            step.durationMs = ms
          }
          step.error = asString(p['error'])
        }
        break
      }

      case 'WorkflowStepAwaitingConnectivity': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step && step.status === 'running') {
          step.status = 'awaiting'
        }
        break
      }

      case 'WorkflowClueSurfaced': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.clues.push({ clueId: asString(p['clueId']), snapshot: p['snapshot'] })
        }
        break
      }

      case 'WorkflowJudgementRendered': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.judgements.push({ judgeActor: asString(p['judgeActor']), verdict: asString(p['verdict']) })
        }
        break
      }
    }
  }

  const run: RunView = { runId, status: runStatus, steps: [...stepMap.values()], workflowId }
  if (runDurationMs !== undefined) {
    run.durationMs = runDurationMs
  }
  if (runError !== undefined) {
    run.error = runError
  }
  return run
}

// ── Status badge ─────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  awaiting: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-400',
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  failed: 'bg-destructive/15 text-destructive',
  running: 'bg-primary/15 text-primary',
}

const STATUS_ICON: Record<string, string> = {
  awaiting: '⏳',
  completed: '✓',
  failed: '✗',
  running: '…',
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-xs font-medium',
        STATUS_STYLES[status] ?? 'bg-muted text-muted-foreground',
      )}
    >
      {STATUS_ICON[status] ?? '?'} {status}
    </span>
  )
}

// ── Step row ─────────────────────────────────────────────────────────────────

function StepRow({ step, index }: { step: StepView; index: number }) {
  const hasDetail = step.error !== undefined || step.clues.length > 0 || step.judgements.length > 0

  return (
    <Collapsible>
      <div className="flex items-start gap-3 rounded-md border border-border p-3">
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-mono font-semibold text-muted-foreground">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-medium">{step.stepId}</span>
            {step.stepType && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{step.stepType}</span>
            )}
            <StatusBadge status={step.status} />
            {step.durationMs !== undefined && (
              <span className="text-xs text-muted-foreground">{step.durationMs} ms</span>
            )}
            {hasDetail && (
              <CollapsibleTrigger asChild>
                <Button className="ml-auto h-6 px-2 text-xs" size="sm" type="button" variant="ghost">
                  Details ▾
                </Button>
              </CollapsibleTrigger>
            )}
          </div>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground">{step.startedAt.slice(0, 19)}</p>
        </div>
      </div>

      {hasDetail && (
        <CollapsibleContent>
          <div className="mb-2 ml-9 space-y-2 rounded-b-md border border-t-0 border-border bg-muted/40 p-3 text-xs">
            {step.error !== undefined && (
              <div>
                <p className="mb-1 font-semibold text-destructive">Error</p>
                <pre className="overflow-auto whitespace-pre-wrap rounded bg-destructive/10 p-2 text-destructive">
                  {step.error}
                </pre>
              </div>
            )}
            {step.judgements.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-foreground">Judgements</p>
                {step.judgements.map((j, i) => (
                  <div className="flex gap-2" key={i}>
                    <span className="text-muted-foreground">{j.judgeActor}:</span>
                    <span className="font-medium">{j.verdict}</span>
                  </div>
                ))}
              </div>
            )}
            {step.clues.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-foreground">Clues ({step.clues.length})</p>
                {step.clues.map(c => (
                  <div className="mb-1" key={c.clueId}>
                    <span className="font-mono text-muted-foreground">{c.clueId}</span>
                    <pre className="mt-0.5 max-h-32 overflow-auto rounded bg-muted p-1.5">
                      {JSON.stringify(c.snapshot, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  )
}

// ── Main component ───────────────────────────────────────────────────────────

export function WorkflowRunDetail() {
  const { runId } = useParams<{ runId: string }>()
  const navigate = useNavigate()

  if (runId === undefined) {
    return null
  }

  return <WorkflowRunDetailInner onBack={() => navigate('/workflows')} runId={runId} />
}

function WorkflowRunDetailInner({ runId, onBack }: { runId: string; onBack: () => void }) {
  const view = useAtomValue(sessionEventsView(runId))
  const refresh = useAtomRefresh(sessionEventsAtom(runId))
  const loading = view.waiting
  const events = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null

  const run = events !== null ? buildRunView(runId, events) : null

  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center gap-2">
        <Button className="text-ring" onClick={onBack} size="sm" type="button" variant="ghost">
          ← Back
        </Button>
        <span className="flex-1 break-all font-mono text-xs text-muted-foreground">{runId}</span>
        <Button disabled={loading} onClick={refresh} size="sm" type="button" variant="secondary">
          {loading ?
            'Loading…'
          : events === null ?
            'Load'
          : 'Refresh'}
        </Button>
      </div>

      {run !== null && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
          <span className="font-mono text-sm font-medium">{run.workflowId || runId}</span>
          <StatusBadge status={run.status} />
          {run.durationMs !== undefined && (
            <span className="text-xs text-muted-foreground">Total: {run.durationMs} ms</span>
          )}
          <span className="text-xs text-muted-foreground">{run.steps.length} steps</span>
          {run.error !== undefined && <p className="mt-1 w-full text-xs text-destructive">{run.error}</p>}
        </div>
      )}

      {error !== null && <p className="text-sm text-destructive">{error}</p>}

      {run !== null && run.steps.length === 0 && events !== null && events.length > 0 && (
        <p className="text-sm text-muted-foreground">Run started — waiting for step events…</p>
      )}
      {run !== null && run.steps.length === 0 && events !== null && events.length === 0 && (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      )}

      {run !== null && run.steps.length > 0 && (
        <div className="space-y-2">
          {run.steps.map((step, i) => (
            <StepRow index={i} key={step.stepId} step={step} />
          ))}
        </div>
      )}
    </Card>
  )
}
