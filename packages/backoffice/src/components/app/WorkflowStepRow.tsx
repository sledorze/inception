import { Button } from '@app/design-system/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@app/design-system/collapsible'
import type { StepView } from './workflowRunView.ts'
import { WorkflowStepStatusBadge } from './WorkflowStepStatusBadge.tsx'

export function WorkflowStepRow({ step, index }: { step: StepView; index: number }) {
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
            <WorkflowStepStatusBadge status={step.status} />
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
