import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@app/design-system/collapsible'
import type { StepView } from './workflowRunView.ts'
import { DocContent } from './DocContent.tsx'
import { WorkflowStepStatusBadge } from './WorkflowStepStatusBadge.tsx'

const JUDGE_DISPLAY: Record<string, string> = { alfred: 'Alfred', claude: 'Alfred', georges: 'Georges' }
const judgeDisplayName = (actor: string): string => JUDGE_DISPLAY[actor] ?? actor

export function WorkflowStepRow({ step, index }: { step: StepView; index: number }) {
  const hasErrorDetail = step.error !== undefined
  const hasClueDetail = step.clues.length > 0

  return (
    <div className="rounded-md border border-border">
      {/* Header row */}
      <div className="flex items-start gap-3 p-3">
        <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-mono font-semibold text-muted-foreground">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-medium">{step.stepId}</span>
            {step.stepType && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{step.stepType}</span>
            )}
            <WorkflowStepStatusBadge status={step.status} />
            {step.durationMs !== undefined && (
              <span className="text-xs text-muted-foreground">{step.durationMs} ms</span>
            )}
          </div>
          <p className="font-mono text-xs text-muted-foreground">{step.startedAt.slice(0, 19)}</p>

          {/* Judgements shown inline — primary result for JUDGEMENT steps */}
          {step.judgements.length > 0 && (
            <div className="mt-2 space-y-1">
              {step.judgements.map((j, i) => (
                <div className="rounded bg-muted/60 px-2 py-1.5" key={i}>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">{judgeDisplayName(j.judgeActor)}</p>
                  <DocContent content={j.verdict} />
                </div>
              ))}
            </div>
          )}

          {/* Clue IDs shown inline — snapshot detail collapsible */}
          {step.clues.length > 0 && (
            <Collapsible>
              <div className="mt-2 flex flex-wrap gap-1">
                {step.clues.map(c => (
                  <span
                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                    key={c.clueId}
                  >
                    {c.clueId}
                  </span>
                ))}
                <CollapsibleTrigger className="ml-1 font-mono text-xs text-ring hover:underline">
                  snapshots ▾
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent>
                <div className="mt-1 space-y-1">
                  {step.clues.map(c => (
                    <div key={c.clueId}>
                      <p className="font-mono text-xs text-muted-foreground">{c.clueId}</p>
                      <pre className="max-h-32 overflow-auto rounded bg-muted p-1.5 text-xs">
                        {JSON.stringify(c.snapshot, null, 2)}
                      </pre>
                    </div>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      </div>

      {/* Error — shown inline, always visible on failure */}
      {hasErrorDetail && (
        <div className="border-t border-border bg-destructive/5 px-3 py-2 text-xs">
          <p className="mb-1 font-semibold text-destructive">Error</p>
          <pre className="overflow-auto whitespace-pre-wrap text-destructive">{step.error}</pre>
        </div>
      )}

      {/* Extra clue snapshots collapsed above; no second Details button needed */}
      {!hasErrorDetail && !hasClueDetail && step.judgements.length === 0 && step.status === 'completed' && (
        <div className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">passed</div>
      )}
    </div>
  )
}
