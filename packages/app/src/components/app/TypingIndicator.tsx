export function TypingIndicator() {
  return (
    <div className="mr-auto flex max-w-[80%] items-center gap-1 rounded-lg bg-muted px-3 py-3">
      <span
        aria-hidden="true"
        className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/40 [animation-delay:0ms]"
      />
      <span
        aria-hidden="true"
        className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/40 [animation-delay:150ms]"
      />
      <span
        aria-hidden="true"
        className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/40 [animation-delay:300ms]"
      />
      <span className="sr-only">Georges is thinking</span>
    </div>
  )
}
