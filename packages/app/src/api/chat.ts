import * as Effect from 'effect/Effect'
import { authedFetch, handleErr } from './auth.ts'

// Bridge: wraps the Promise fetch chain in an Effect, converting thrown errors to string.
// authedFetch + handleErr remain Promise-based (they are the fetch adapter layer).
const apiEffect = <T>(fn: () => Promise<T>): Effect.Effect<T, string> =>
  Effect.tryPromise({ catch: e => String(e), try: fn })

interface ScriptEntry {
  exitCode: number
  handleId: string
  role: string
  script: string
  summary: string
}

export interface Turn {
  correlationId: string
  goal: string
  reply?: string
  clarifyQuestion?: string
  clarifyAnswer?: string
  turnIndex: number
  scripts?: readonly ScriptEntry[]
}

export interface SessionSummary {
  sessionId: string
  eventCount: number
  goalCount: number
  lastActivity: string
  title?: string
}

export interface SendResult {
  correlationId: string
  sessionId: string
  text?: string
  clarifyQuestion?: string
}

export interface RespondResult {
  correlationId: string
  sessionId: string
}

export const sendMessage = (sessionId: string, goal: string, handleId: string): Effect.Effect<SendResult, string> =>
  apiEffect(() =>
    authedFetch('/api/goals', {
      body: JSON.stringify({ goal, handleId, sessionId }),
      method: 'POST',
    })
      .then(handleErr)
      .then(res => res.json()),
  )

export const listSessions: Effect.Effect<readonly SessionSummary[], string> = apiEffect(() =>
  authedFetch('/api/sessions', { method: 'GET' })
    .then(handleErr)
    .then(res => res.json()),
)

export const getTurns = (sessionId: string): Effect.Effect<readonly Turn[], string> =>
  apiEffect(() =>
    authedFetch(`/api/sessions/${encodeURIComponent(sessionId)}/turns`, { method: 'GET' })
      .then(handleErr)
      .then(res => res.json()),
  )

export const respondToGoal = (
  sessionId: string,
  correlationId: string,
  answer: string,
): Effect.Effect<RespondResult, string> =>
  apiEffect(() =>
    authedFetch(`/api/sessions/${encodeURIComponent(sessionId)}/respond`, {
      body: JSON.stringify({ answer, correlationId }),
      method: 'POST',
    })
      .then(handleErr)
      .then(res => res.json()),
  )

export const deleteSession = (sessionId: string): Effect.Effect<void, string> =>
  apiEffect(() =>
    authedFetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
      .then(handleErr)
      .then(() => undefined),
  )

export const renameSession = (sessionId: string, title: string): Effect.Effect<void, string> =>
  apiEffect(() =>
    authedFetch(`/api/sessions/${encodeURIComponent(sessionId)}/rename`, {
      body: JSON.stringify({ title }),
      method: 'POST',
    })
      .then(handleErr)
      .then(() => undefined),
  )

export interface TenantSummary {
  readonly id: string
  readonly name: string
}

export const listTenants: Effect.Effect<readonly TenantSummary[], string> = apiEffect(() =>
  authedFetch('/api/tenants', { method: 'GET' })
    .then(handleErr)
    .then(res => res.json()),
)

export const createTenant = (id: string, name: string): Effect.Effect<void, string> =>
  apiEffect(() =>
    authedFetch('/api/tenants', {
      body: JSON.stringify({ id, name }),
      method: 'POST',
    })
      .then(handleErr)
      .then(() => undefined),
  )

export const renameTenant = (id: string, name: string): Effect.Effect<void, string> =>
  apiEffect(() =>
    authedFetch(`/api/tenants/${encodeURIComponent(id)}`, {
      body: JSON.stringify({ name }),
      method: 'PATCH',
    })
      .then(handleErr)
      .then(() => undefined),
  )
