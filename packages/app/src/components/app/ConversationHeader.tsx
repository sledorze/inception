import { Button } from '@app/design-system/button'

interface Props {
  sessionId: string
  onBack: () => void
  onCopyLink: () => void
}

export function ConversationHeader({ sessionId, onBack, onCopyLink }: Props) {
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2">
      <Button className="sm:hidden" data-testid="conv-back" onClick={onBack} size="sm" type="button" variant="ghost">
        ← Conversations
      </Button>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">Chat with Georges</h2>
        <p className="truncate font-mono text-[11px] text-muted-foreground" data-testid="conv-session-id">
          Session: {sessionId}
        </p>
      </div>
      <Button
        aria-label="Copy conversation link"
        className="ml-auto"
        data-testid="conv-copy-link"
        onClick={onCopyLink}
        size="icon"
        title="Copy conversation link"
        type="button"
        variant="ghost"
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
          <path
            d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </Button>
    </div>
  )
}
