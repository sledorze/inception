import { Button } from '@app/design-system/button'
import { Input } from '@app/design-system/input'
import { Textarea } from '@app/design-system/textarea'

interface Props {
  // Normal compose
  goal: string
  handleId: string
  onGoalChange: (v: string) => void
  onHandleChange: (v: string) => void
  onSend: () => void
  // Clarify mode
  showClarifyArea: boolean
  clarifyQuestion: string | undefined
  clarifyAnswer: string
  onClarifyAnswerChange: (v: string) => void
  onClarifySubmit: () => void
  // Shared
  busy: boolean
  clarifyBusy: boolean
  error: string | null
}

export function ComposeBar({
  goal,
  handleId,
  onGoalChange,
  onHandleChange,
  onSend,
  showClarifyArea,
  clarifyQuestion,
  clarifyAnswer,
  onClarifyAnswerChange,
  onClarifySubmit,
  busy,
  clarifyBusy,
  error,
}: Props) {
  return (
    <div className="shrink-0 border-t border-border bg-background px-4 py-3">
      {showClarifyArea && (
        <div className="flex items-start gap-2" data-testid="conv-clarify-input-area">
          <Textarea
            aria-label={clarifyQuestion !== undefined ? `Answer: ${clarifyQuestion}` : 'Answering…'}
            className="flex-1"
            data-testid="conv-clarify-answer"
            onChange={e => onClarifyAnswerChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && e.ctrlKey) {
                onClarifySubmit()
              }
            }}
            placeholder={clarifyQuestion !== undefined ? `Answer: ${clarifyQuestion}` : 'Answering…'}
            rows={2}
            value={clarifyAnswer}
          />
          <Button
            data-testid="conv-clarify-submit"
            disabled={busy || clarifyBusy}
            onClick={onClarifySubmit}
            size="sm"
            type="button"
          >
            {busy || clarifyBusy ? 'Thinking…' : 'Answer'}
          </Button>
        </div>
      )}

      {!showClarifyArea && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex w-full flex-col gap-0.5 sm:w-36 sm:shrink-0">
            <label className="text-xs text-muted-foreground" htmlFor="conv-handle-id">
              Dataset
            </label>
            <Input
              data-testid="conv-handle"
              id="conv-handle-id"
              onChange={e => onHandleChange(e.target.value)}
              placeholder="handleId"
              title="Data handle ID — the dataset Georges will inspect"
              value={handleId}
            />
          </div>
          <Textarea
            aria-label="Message Georges"
            className="flex-1"
            data-testid="conv-goal"
            onChange={e => onGoalChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && e.ctrlKey) {
                onSend()
              }
            }}
            placeholder="Ask Georges anything…"
            rows={2}
            value={goal}
          />
          <Button
            className="w-full sm:w-auto"
            data-testid="conv-send"
            disabled={busy}
            onClick={onSend}
            size="sm"
            type="button"
          >
            {busy ? 'Thinking…' : 'Send'}
          </Button>
        </div>
      )}

      {error !== null && (
        <pre aria-live="polite" className="mt-2 rounded bg-destructive/10 p-2 text-xs text-destructive" role="alert">
          {error}
        </pre>
      )}
    </div>
  )
}
