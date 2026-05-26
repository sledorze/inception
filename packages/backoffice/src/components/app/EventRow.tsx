import { useState } from 'react'
import * as Effect from 'effect/Effect'
import { Button } from '@app/design-system/button'
import { Spinner } from '@app/design-system/spinner'
import type { ReplayResult, SessionEvent } from '../../hooks/admin.ts'
import { replayExchange } from '../../hooks/admin.ts'
import { DocContent } from './DocContent.tsx'
import { FlagForm } from './FlagForm.tsx'

type Payload = Record<string, unknown>

function str(p: Payload, key: string): string | null {
  const v = p[key]
  return typeof v === 'string' ? v : null
}

function extractMarkdown(event: SessionEvent): { label: string; md: string; collapsible?: boolean }[] {
  if (event.payload === '[redacted]' || typeof event.payload !== 'object' || event.payload === null) {
    return []
  }
  const p = event.payload as Payload
  switch (event.kind) {
    case 'GoalSubmitted': {
      const goal = str(p, 'goal')
      return goal !== null ? [{ label: 'Goal', md: goal }] : []
    }
    case 'GoalCompleted': {
      const text = str(p, 'text')
      return text !== null ? [{ label: 'Response', md: text }] : []
    }
    case 'ClarifyRequested': {
      const question = str(p, 'question')
      return question !== null ? [{ label: 'Question', md: question }] : []
    }
    case 'ClarifyAnswered': {
      const question = str(p, 'question')
      const answer = str(p, 'answer')
      return [
        ...(question !== null ? [{ label: 'Question', md: question }] : []),
        ...(answer !== null ? [{ label: 'Answer', md: answer }] : []),
      ]
    }
    case 'WorkflowJudgementRendered': {
      const verdict = str(p, 'verdict')
      const actor = str(p, 'judgeActor') ?? 'Judge'
      return verdict !== null ? [{ label: actor, md: verdict }] : []
    }
    case 'LlmReasoningCaptured': {
      const reasoning = str(p, 'reasoningText')
      return reasoning !== null ?
          [{ collapsible: true, label: `Reasoning (${reasoning.length} chars)`, md: reasoning }]
        : []
    }
    default:
      return []
  }
}

export function EventRow({ event }: { event: SessionEvent }) {
  const [flagging, setFlagging] = useState(false)
  const [replay, setReplay] = useState<ReplayResult | null>(null)
  const [replaying, setReplaying] = useState(false)
  const [replayErr, setReplayErr] = useState<string | null>(null)

  const doReplay = async () => {
    setReplaying(true)
    setReplayErr(null)
    try {
      const r = await Effect.runPromise(replayExchange(event.correlationId))
      setReplay(r)
    } catch (e: unknown) {
      setReplayErr(String(e))
    } finally {
      setReplaying(false)
    }
  }

  const isGoalKind =
    event.kind === 'GoalSubmitted' ||
    event.kind === 'GoalCompleted' ||
    event.kind === 'ClarifyRequested' ||
    event.kind === 'ClarifyAnswered'

  const markdownSections = extractMarkdown(event)
  const hasMarkdown = markdownSections.length > 0

  return (
    <div className="space-y-1 rounded border p-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-muted-foreground">{event.occurredAt.slice(0, 19)}</span>
        <span className="rounded bg-muted px-1 font-mono">{event.kind}</span>
        <span className="text-muted-foreground">[{event.actor}]</span>
        <div className="ml-auto flex gap-1">
          {isGoalKind && (
            <Button disabled={replaying} onClick={doReplay} size="sm" type="button" variant="outline">
              {replaying ?
                <Spinner className="size-3" />
              : 'Replay'}
            </Button>
          )}
          <Button
            onClick={() => setFlagging(f => !f)}
            size="sm"
            title="Annotate this exchange with a severity rating for admin review"
            type="button"
            variant="outline"
          >
            Flag
          </Button>
        </div>
      </div>

      {hasMarkdown &&
        markdownSections.map(({ label, md, collapsible }) => (
          <details key={label} className="mt-1" open={!collapsible}>
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground">{label}</summary>
            <div className="mt-1 rounded bg-muted/40 px-3 py-2">
              <DocContent content={md} />
            </div>
          </details>
        ))}

      {!hasMarkdown && event.payload !== '[redacted]' && (
        <div className="mt-1 max-h-48 overflow-auto rounded bg-muted/40">
          <DocContent content={`\`\`\`json\n${JSON.stringify(event.payload, null, 2)}\n\`\`\``} />
        </div>
      )}

      {flagging && <FlagForm correlationId={event.correlationId} onDone={() => setFlagging(false)} />}

      {replay && (
        <div className="mt-2 grid grid-cols-2 gap-2 rounded border p-2">
          {(['before', 'after'] as const).map(side => (
            <div key={side}>
              <p className="mb-1 font-semibold capitalize text-muted-foreground">{side}</p>
              {replay[side] !== null ?
                <div className="rounded bg-muted/40 px-3 py-2">
                  <DocContent content={replay[side] as string} />
                </div>
              : <span className="text-muted-foreground">(none)</span>}
            </div>
          ))}
        </div>
      )}

      {replayErr && <p className="text-destructive">{replayErr}</p>}
    </div>
  )
}
