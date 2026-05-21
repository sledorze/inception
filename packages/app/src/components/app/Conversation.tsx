import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Check, Copy } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@app/design-system/collapsible'
import { Input } from '@app/design-system/input'
import { Textarea } from '@app/design-system/textarea'
import { GeorgesLogo } from '@app/design-system/logos'
import { copyLinkAtom, respondAtom, respondView, sendGoalAtom, sendGoalView, turnsView } from '../../atoms.ts'
import 'highlight.js/styles/atom-one-dark.css'

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const preRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    if (!copied) {
      return
    }
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])

  return (
    <div className="group relative mb-2 overflow-hidden rounded-lg shadow-md">
      <pre ref={preRef} className="overflow-x-auto p-4 font-mono text-sm leading-relaxed">
        {children}
      </pre>
      <Button
        aria-label={copied ? 'Copied' : 'Copy code'}
        className="code-copy-btn absolute right-2 top-2 z-10 h-auto w-auto rounded-md p-1.5 opacity-0 transition-all group-hover:opacity-100"
        onClick={() => {
          void navigator.clipboard.writeText(preRef.current?.innerText ?? '')
          setCopied(true)
        }}
        size="icon"
        type="button"
        variant="ghost"
      >
        {copied ?
          <Check className="size-3.5" />
        : <Copy className="size-3.5" />}
      </Button>
    </div>
  )
}

const mdComponents: Components = {
  code({ className, children, ...props }) {
    if (className) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }
    return (
      <code className="rounded-sm bg-muted/80 px-1 py-0.5 font-mono text-[0.82em]" {...props}>
        {children}
      </code>
    )
  },
  em: ({ children }) => <em className="italic">{children}</em>,
  h1: ({ children }) => <h1 className="mb-2 text-base font-bold">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-1.5 text-sm font-bold">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
  li: ({ children }) => <li className="mb-0.5">{children}</li>,
  ol: ({ children }) => <ol className="mb-2 list-decimal pl-4">{children}</ol>,
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  td: ({ children }) => <td className="px-2 py-1 align-top text-foreground">{children}</td>,
  th: ({ children }) => <th className="px-2 py-1 text-left font-semibold text-foreground">{children}</th>,
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-border last:border-0">{children}</tr>,
  ul: ({ children }) => <ul className="mb-2 list-disc pl-4">{children}</ul>,
}

export function Conversation() {
  const { sessionId } = useParams()
  const navigate = useNavigate()

  const view = useAtomValue(turnsView(sessionId ?? ''))
  const send = useAtomSet(sendGoalAtom)
  const sendState = useAtomValue(sendGoalView)
  const respond = useAtomSet(respondAtom)
  const respondState = useAtomValue(respondView)
  const copyLink = useAtomSet(copyLinkAtom)

  const [goal, setGoal] = useState('')
  const [handleId, setHandleId] = useState('synthetic-001')
  const [pendingGoal, setPendingGoal] = useState<string | null>(null)
  const [answeredCid, setAnsweredCid] = useState<string | null>(null)
  const [clarifyAnswer, setClarifyAnswer] = useState('')
  const [clarifyBusy, setClarifyBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const turns = view._tag === 'Ready' ? view.value : []
  const loadError = view._tag === 'Error' ? view.message : null
  const sendError = sendState._tag === 'Error' ? sendState.message : null
  const respondErr = respondState._tag === 'Error' ? respondState.message : null
  const error = sendError ?? respondErr ?? loadError
  const busy = sendState.waiting || respondState.waiting

  // Clarification is in-flight state for the just-sent goal — read it from the
  // authoritative POST response (sendGoalView), not the /turns transcript:
  // ClarifyRequested is persisted under sessionId='bootstrap' (toolkit context
  // gap), so it never appears in GET /api/sessions/:id/turns.
  const sentClarify =
    sendState._tag === 'Ready' && sendState.value.clarifyQuestion !== undefined ?
      { correlationId: sendState.value.correlationId, question: sendState.value.clarifyQuestion }
    : null
  const pendingClarify = sentClarify !== null && sentClarify.correlationId !== answeredCid ? sentClarify : null
  const clarifyPending = pendingClarify !== null
  // Keep the clarify input visible (in "Thinking…" state) until the respond settles.
  const showClarifyArea = clarifyPending || clarifyBusy

  // Drop the optimistic bubble once the send settles with no pending clarify
  // (the key-bus refetch has hydrated the authoritative transcript by then).
  useEffect(() => {
    if (!sendState.waiting && !respondState.waiting && !clarifyPending) {
      setPendingGoal(null)
    }
  }, [sendState.waiting, respondState.waiting, clarifyPending])

  // Clear clarifyBusy once the respond atom settles (response received or error).
  useEffect(() => {
    if (!respondState.waiting && clarifyBusy) {
      setClarifyBusy(false)
    }
  }, [respondState.waiting, clarifyBusy])

  // Avoid a duplicate user bubble once the real turn arrives in the transcript.
  useEffect(() => {
    if (pendingGoal !== null && turns.some(t => t.goal === pendingGoal)) {
      setPendingGoal(null)
    }
  }, [turns, pendingGoal])

  useEffect(() => {
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [turns.length, busy])

  if (sessionId === undefined) {
    return null
  }

  const handleSend = () => {
    const trimmed = goal.trim()
    if (!trimmed) {
      return
    }
    setPendingGoal(trimmed)
    setGoal('')
    send({ goal: trimmed, handleId, sessionId })
  }

  const handleClarifySubmit = () => {
    const trimmed = clarifyAnswer.trim()
    if (pendingClarify === null || !trimmed) {
      return
    }
    setClarifyAnswer('')
    setClarifyBusy(true)
    setAnsweredCid(pendingClarify.correlationId)
    respond({ answer: trimmed, correlationId: pendingClarify.correlationId, sessionId })
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2">
        <Button
          className="sm:hidden"
          data-testid="conv-back"
          onClick={() => navigate('/')}
          size="sm"
          type="button"
          variant="ghost"
        >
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
          onClick={() => {
            copyLink()
          }}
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

      <div
        aria-label="Conversation with Georges"
        aria-live="polite"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
        data-testid="conv-transcript"
        ref={scrollRef}
        role="log"
      >
        {turns.length === 0 && pendingGoal === null && !busy && (
          <div className="m-auto flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-medium">No messages yet</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Georges inspects your data handles using tools. Ask it to describe, analyse, or run scripts against a
              dataset.
            </p>
            <Button onClick={() => setGoal('What is synthetic-001?')} size="sm" type="button" variant="outline">
              Try: "What is synthetic-001?"
            </Button>
          </div>
        )}

        {turns.map((t, i) => (
          <div className="flex flex-col gap-1" key={t.correlationId}>
            <p className="ml-auto max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground shadow-sm">
              {t.goal}
            </p>
            {t.scripts !== undefined &&
              t.scripts.length > 0 &&
              t.scripts.map((s, j) => (
                <Collapsible
                  className="mr-auto max-w-[80%] rounded-lg bg-muted px-3 py-1 text-sm"
                  data-testid={`conv-script-${i}-${j}`}
                  key={`${i}-${j}`}
                >
                  <CollapsibleTrigger className="w-full text-left text-xs text-muted-foreground hover:text-foreground/80">
                    Georges ran code (exit {s.exitCode}) on {s.handleId}
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <Markdown
                      components={mdComponents}
                      rehypePlugins={[[rehypeHighlight, { detect: true }]]}
                      remarkPlugins={[remarkGfm]}
                    >
                      {`\`\`\`\n${s.script}\n\`\`\``}
                    </Markdown>
                  </CollapsibleContent>
                </Collapsible>
              ))}
            {t.reply !== undefined && (
              <div className="mr-auto flex max-w-[80%] items-start gap-2">
                <GeorgesLogo className="mt-0.5 shrink-0" size={24} />
                <div
                  className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground/80 shadow-sm"
                  data-testid={`conv-reply-${i}`}
                >
                  <Markdown
                    components={mdComponents}
                    rehypePlugins={[[rehypeHighlight, { detect: true }]]}
                    remarkPlugins={[remarkGfm]}
                  >
                    {t.reply}
                  </Markdown>
                </div>
              </div>
            )}
            {t.clarifyQuestion !== undefined && t.reply === undefined && (
              <div className="mr-auto flex max-w-[80%] items-start gap-2">
                <GeorgesLogo className="mt-0.5 shrink-0" size={24} />
                <p
                  className="rounded-lg bg-muted px-3 py-2 text-sm italic text-muted-foreground"
                  data-testid={`conv-clarify-${i}`}
                >
                  Georges asks: {t.clarifyQuestion}
                </p>
              </div>
            )}
            {t.clarifyAnswer !== undefined && (
              <p className="ml-auto text-right text-xs text-muted-foreground">You answered: {t.clarifyAnswer}</p>
            )}
          </div>
        ))}

        {pendingGoal !== null && (
          <p
            className="ml-auto max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground shadow-sm opacity-70"
            data-testid="conv-pending-goal"
          >
            {pendingGoal}
          </p>
        )}

        {pendingClarify !== null && (
          <p
            className="mr-auto max-w-[80%] rounded-lg bg-muted px-3 py-2 text-sm italic text-muted-foreground"
            data-testid={`conv-clarify-${turns.length}`}
          >
            Georges asks: {pendingClarify.question}
          </p>
        )}

        {busy && (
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
        )}
      </div>

      <div className="shrink-0 border-t border-border bg-background px-4 py-3">
        {showClarifyArea && (
          <div className="flex items-start gap-2" data-testid="conv-clarify-input-area">
            <Textarea
              aria-label={pendingClarify !== null ? `Answer: ${pendingClarify.question}` : 'Answering…'}
              className="flex-1"
              data-testid="conv-clarify-answer"
              onChange={e => setClarifyAnswer(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && e.ctrlKey) {
                  handleClarifySubmit()
                }
              }}
              placeholder={pendingClarify !== null ? `Answer: ${pendingClarify.question}` : 'Answering…'}
              rows={2}
              value={clarifyAnswer}
            />
            <Button
              data-testid="conv-clarify-submit"
              disabled={busy || clarifyBusy}
              onClick={handleClarifySubmit}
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
                onChange={e => setHandleId(e.target.value)}
                placeholder="handleId"
                title="Data handle ID — the dataset Georges will inspect (e.g. synthetic-001)"
                value={handleId}
              />
            </div>
            <Textarea
              aria-label="Message Georges"
              className="flex-1"
              data-testid="conv-goal"
              onChange={e => setGoal(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && e.ctrlKey) {
                  handleSend()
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
              onClick={handleSend}
              size="sm"
              type="button"
            >
              {busy ? 'Thinking…' : 'Send'}
            </Button>
          </div>
        )}

        {error && (
          <pre aria-live="polite" className="mt-2 rounded bg-destructive/10 p-2 text-xs text-destructive" role="alert">
            {error}
          </pre>
        )}
      </div>
    </div>
  )
}
