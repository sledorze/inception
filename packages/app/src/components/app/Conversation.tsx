import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { GeorgesLogo } from '@app/design-system/logos'
import { copyLinkAtom, respondAtom, respondView, sendGoalAtom, sendGoalView, turnsView } from '../../atoms.ts'
import { ComposeBar } from './ComposeBar.tsx'
import { ConversationHeader } from './ConversationHeader.tsx'
import { TurnItem } from './TurnItem.tsx'
import { TypingIndicator } from './TypingIndicator.tsx'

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
  const showClarifyArea = clarifyPending || clarifyBusy

  useEffect(() => {
    if (!sendState.waiting && !respondState.waiting && !clarifyPending) {
      setPendingGoal(null)
    }
  }, [sendState.waiting, respondState.waiting, clarifyPending])

  useEffect(() => {
    if (!respondState.waiting && clarifyBusy) {
      setClarifyBusy(false)
    }
  }, [respondState.waiting, clarifyBusy])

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
      <ConversationHeader onBack={() => navigate('/')} onCopyLink={copyLink} sessionId={sessionId} />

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
            <GeorgesLogo size={48} />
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
          <TurnItem index={i} key={t.correlationId} turn={t} />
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
          <div className="mr-auto flex max-w-[80%] items-start gap-2">
            <GeorgesLogo className="mt-0.5 shrink-0" size={24} />
            <p
              className="rounded-lg bg-muted px-3 py-2 text-sm italic text-muted-foreground"
              data-testid={`conv-clarify-${turns.length}`}
            >
              Georges asks: {pendingClarify.question}
            </p>
          </div>
        )}

        {busy && <TypingIndicator />}
      </div>

      <ComposeBar
        busy={busy}
        clarifyAnswer={clarifyAnswer}
        clarifyBusy={clarifyBusy}
        clarifyQuestion={pendingClarify?.question}
        error={error}
        goal={goal}
        handleId={handleId}
        onClarifyAnswerChange={setClarifyAnswer}
        onClarifySubmit={handleClarifySubmit}
        onGoalChange={setGoal}
        onHandleChange={setHandleId}
        onSend={handleSend}
        showClarifyArea={showClarifyArea}
      />
    </div>
  )
}
