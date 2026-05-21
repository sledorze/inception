import { GeorgesLogo } from '@app/design-system/logos'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@app/design-system/collapsible'
import type { Turn } from '../../atoms.ts'
import { MarkdownContent } from './MarkdownContent.tsx'

interface Props {
  turn: Turn
  index: number
}

export function TurnItem({ turn, index }: Props) {
  return (
    <div className="flex flex-col gap-1">
      {/* User bubble */}
      <p className="ml-auto max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground shadow-sm">
        {turn.goal}
      </p>

      {/* Script executions */}
      {turn.scripts !== undefined &&
        turn.scripts.map((s, j) => (
          <Collapsible
            className="mr-auto max-w-[80%] rounded-lg bg-muted px-3 py-1 text-sm"
            data-testid={`conv-script-${index}-${j}`}
            key={`${index}-${j}`}
          >
            <CollapsibleTrigger className="w-full text-left text-xs text-muted-foreground hover:text-foreground/80">
              Georges ran code (exit {s.exitCode}) on {s.handleId}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <MarkdownContent>{`\`\`\`\n${s.script}\n\`\`\``}</MarkdownContent>
            </CollapsibleContent>
          </Collapsible>
        ))}

      {/* Bot reply */}
      {turn.reply !== undefined && (
        <div className="mr-auto flex max-w-[80%] items-start gap-2">
          <GeorgesLogo className="mt-0.5 shrink-0" size={24} />
          <div
            className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground/80 shadow-sm"
            data-testid={`conv-reply-${index}`}
          >
            <MarkdownContent>{turn.reply}</MarkdownContent>
          </div>
        </div>
      )}

      {/* Clarify question from transcript */}
      {turn.clarifyQuestion !== undefined && turn.reply === undefined && (
        <div className="mr-auto flex max-w-[80%] items-start gap-2">
          <GeorgesLogo className="mt-0.5 shrink-0" size={24} />
          <p
            className="rounded-lg bg-muted px-3 py-2 text-sm italic text-muted-foreground"
            data-testid={`conv-clarify-${index}`}
          >
            Georges asks: {turn.clarifyQuestion}
          </p>
        </div>
      )}

      {/* User's clarify answer */}
      {turn.clarifyAnswer !== undefined && (
        <p className="ml-auto text-right text-xs text-muted-foreground">You answered: {turn.clarifyAnswer}</p>
      )}
    </div>
  )
}
