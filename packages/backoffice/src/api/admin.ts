import * as Effect from 'effect/Effect'
import { authedFetch, getJson, handleErr } from './auth.ts'

// Bridge: wraps the Promise fetch chain in an Effect, converting thrown errors to string.
const apiEffect = <T>(fn: () => Promise<T>): Effect.Effect<T, string> =>
  Effect.tryPromise({ catch: e => String(e), try: fn })

export interface LoopHealth {
  eventCount: number
  openPainItems: number
  openTodoItems: number
  doneTodoItems: number
  archivedPainItems: number
}

export interface PainTag {
  tagId: string
  name: string
  color: string
  meaning: string
}

export interface PainItem {
  id: string
  title: string
  severity: string
  status: string
  openedBy?: string
  symptom?: string
  candidateFix?: string
  tags?: readonly string[]
}

export interface TodoItem {
  id: string
  phase: string
  title: string
  status: string
}

export const getMetrics: Effect.Effect<LoopHealth, string> = apiEffect(() =>
  getJson('/api/admin/metrics', { method: 'GET' }),
)

export const getPainTags: Effect.Effect<readonly PainTag[], string> = apiEffect(() =>
  getJson<readonly PainTag[]>('/api/admin/pain-tags'),
)

export const definePainTag = (tag: PainTag): Effect.Effect<{ tagId: string }, string> =>
  apiEffect(() =>
    authedFetch('/api/admin/pain-tags', {
      body: JSON.stringify(tag),
      method: 'POST',
    })
      .then(handleErr)
      .then(r => r.json()),
  )

export const getPain: Effect.Effect<readonly PainItem[], string> = apiEffect(() =>
  getJson('/api/admin/pain', { method: 'GET' }),
)

export const getWork: Effect.Effect<readonly TodoItem[], string> = apiEffect(() =>
  getJson('/api/admin/work', { method: 'GET' }),
)

// ─── Phase 8 — Exchange review loop ──────────────────────────────────────────

export interface SessionSummary {
  sessionId: string
  eventCount: number
  goalCount: number
  lastActivity: string
}

export interface SessionEvent {
  id: string
  kind: string
  actor: string
  correlationId: string
  occurredAt: string
  sessionId: string
  payload: unknown
}

export interface Pattern {
  key: string
  count: number
  examples: readonly string[]
  firstSeen: string
  lastSeen: string
}

export interface ReplayResult {
  before: string | null
  after: string | null
  replayCorrelationId: string
}

export const getSessions: Effect.Effect<readonly SessionSummary[], string> = apiEffect(() =>
  authedFetch('/api/sessions', { method: 'GET' })
    .then(handleErr)
    .then(r => r.json()),
)

export const getSessionEvents = (sessionId: string): Effect.Effect<readonly SessionEvent[], string> =>
  apiEffect(() =>
    authedFetch(`/api/sessions/${encodeURIComponent(sessionId)}/events`, { method: 'GET' })
      .then(handleErr)
      .then(r => r.json()),
  )

export const flagExchange = (
  correlationId: string,
  note: string,
  severity: 'observation' | 'issue' | 'blocker',
): Effect.Effect<void, string> =>
  apiEffect(() =>
    authedFetch(`/api/exchanges/${encodeURIComponent(correlationId)}/flag`, {
      body: JSON.stringify({ note, severity }),
      method: 'POST',
    })
      .then(handleErr)
      .then(() => undefined),
  )

export const getPatterns: Effect.Effect<readonly Pattern[], string> = apiEffect(() =>
  authedFetch('/api/patterns', { method: 'GET' })
    .then(handleErr)
    .then(r => r.json()),
)

export const getAgentMd: Effect.Effect<{ content: string }, string> = apiEffect(() =>
  authedFetch('/api/agent-md', { method: 'GET' })
    .then(handleErr)
    .then(r => r.json()),
)

export const patchAgentMd = (
  content: string,
  rationale: string,
  patternIds?: readonly string[],
): Effect.Effect<{ prevHash: string; newHash: string }, string> =>
  apiEffect(() =>
    authedFetch('/api/agent-md', {
      body: JSON.stringify({ content, patternIds: patternIds ?? [], rationale }),
      method: 'PATCH',
    })
      .then(handleErr)
      .then(r => r.json()),
  )

export const replayExchange = (correlationId: string): Effect.Effect<ReplayResult, string> =>
  apiEffect(() =>
    authedFetch(`/api/exchanges/${encodeURIComponent(correlationId)}/replay`, { method: 'POST' })
      .then(handleErr)
      .then(r => r.json()),
  )

// ─── Settings ─────────────────────────────────────────────────────────────────

export interface AppSettings {
  llmApiKey: string
  llmBaseUrl: string
  llmLastError: string | null
  llmLastGoodUrl: string | null
  llmModel: string
  sessionMaxTurns: number
}

export const getSettings: Effect.Effect<AppSettings, string> = apiEffect(() =>
  authedFetch('/api/settings', { method: 'GET' })
    .then(handleErr)
    .then(r => r.json()),
)

export const patchSettings = (updates: Partial<AppSettings>): Effect.Effect<AppSettings, string> =>
  apiEffect(() =>
    authedFetch('/api/settings', {
      body: JSON.stringify(updates),
      method: 'PATCH',
    })
      .then(handleErr)
      .then(r => r.json()),
  )

// ─── Document edits (S4) ──────────────────────────────────────────────────────

export interface DocumentEditProposal {
  actor: string
  contentHash: string
  occurredAt: string
  payload: {
    content: string
    docPath: string
    evidenceCorrelationIds: readonly string[]
    rationale: string
  }
}

export interface AlfredAnalysisResult {
  analysisId: string
  sessionId: string
}

export const triggerAlfred = (hint?: string): Effect.Effect<AlfredAnalysisResult, string> =>
  apiEffect(() =>
    authedFetch('/api/admin/alfred/analyze', {
      body: JSON.stringify(hint !== undefined ? { hint } : {}),
      method: 'POST',
    })
      .then(handleErr)
      .then(r => r.json()),
  )

export const listDocumentEdits: Effect.Effect<readonly DocumentEditProposal[], string> = apiEffect(() =>
  getJson<readonly DocumentEditProposal[]>('/api/document-edits'),
)

export const approveDocumentEdit = (proposalId: string): Effect.Effect<{ prevHash: string; newHash: string }, string> =>
  apiEffect(() =>
    authedFetch(`/api/document-edits/${encodeURIComponent(proposalId)}/approve`, { method: 'POST' })
      .then(handleErr)
      .then(r => r.json()),
  )

export const rejectDocumentEdit = (proposalId: string, reason?: string): Effect.Effect<{ status: string }, string> =>
  apiEffect(() =>
    authedFetch(`/api/document-edits/${encodeURIComponent(proposalId)}/reject`, {
      body: JSON.stringify({ reason: reason ?? 'rejected by admin' }),
      method: 'POST',
    })
      .then(handleErr)
      .then(r => r.json()),
  )

export const triggerIdleCycle: Effect.Effect<{ sessionId: string; eventId: string }, string> = apiEffect(() =>
  authedFetch('/api/admin/idle', { method: 'POST' })
    .then(handleErr)
    .then(r => r.json()),
)

// ── Workflows (S17) ──────────────────────────────────────────────────────────

export interface WorkflowSummary {
  id: string
  name: string
  version: number
  trigger: { kind: string }
}

export interface WorkflowRunResult {
  runId: string
}

export const listWorkflows: Effect.Effect<readonly WorkflowSummary[], string> = apiEffect(() =>
  getJson<readonly WorkflowSummary[]>('/api/admin/workflows'),
)

export const triggerWorkflow = (workflowId: string): Effect.Effect<WorkflowRunResult, string> =>
  apiEffect(() =>
    authedFetch(`/api/admin/workflows/${encodeURIComponent(workflowId)}/run`, { method: 'POST' })
      .then(handleErr)
      .then(r => r.json()),
  )

export interface WorkflowRunSummary {
  runId: string
  workflowId: string
  version: number
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  startedAt: string
  durationMs?: number
  stepCount?: number
  error?: string
  failedStepId?: string
}

export const listWorkflowRuns: Effect.Effect<readonly WorkflowRunSummary[], string> = apiEffect(() =>
  getJson<readonly WorkflowRunSummary[]>('/api/admin/workflow-runs'),
)

// ── Alfred reports (17.2b) ───────────────────────────────────────────────────

export interface AlfredReportSummary {
  name: string
  ref: string
}

export interface AlfredReportDetail {
  content: string
  name: string
}

export const listAlfredReports: Effect.Effect<readonly AlfredReportSummary[], string> = apiEffect(() =>
  getJson<readonly AlfredReportSummary[]>('/api/admin/alfred/reports'),
)

export const getAlfredReport = (name: string): Effect.Effect<AlfredReportDetail, string> =>
  apiEffect(() => getJson<AlfredReportDetail>(`/api/admin/alfred/reports/${encodeURIComponent(name)}`))

// ── TODO detail (17.9) ───────────────────────────────────────────────────────

export interface TodoItemDetail {
  id: string
  phase: string
  title: string
  status: string
  body: string | null
}

export const getTodoItemDetail = (id: string): Effect.Effect<TodoItemDetail, string> =>
  apiEffect(() => getJson<TodoItemDetail>(`/api/admin/work/${encodeURIComponent(id)}`))

// ── Docs viewer ──────────────────────────────────────────────────────────────

export interface DocContent {
  content: string
  name: string
}

export const getDoc = (name: string): Effect.Effect<DocContent, string> =>
  apiEffect(() => getJson<DocContent>(`/api/admin/docs/${encodeURIComponent(name)}`))

// ── LMStudio model browser (17.8) ────────────────────────────────────────────

export interface LmStudioModelsResult {
  models: readonly string[]
}

export const getLmStudioModels: Effect.Effect<LmStudioModelsResult, string> = apiEffect(() =>
  getJson<LmStudioModelsResult>('/api/admin/lmstudio/models'),
)
