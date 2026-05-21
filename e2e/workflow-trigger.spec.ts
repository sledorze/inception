/**
 * E2E: Workflow admin API — list + trigger (17.exec.11).
 *
 * Proves the full HTTP stack for workflow management:
 *   GET  /api/admin/workflows        — list seeded workflows
 *   POST /api/admin/workflows/:id/run — trigger a run, return {runId}
 *   GET  /api/admin/trace             — verify WorkflowRunRequested emitted
 *
 * This is an HTTP-level E2E (uses Playwright's `request` fixture). The
 * back-office UI is a separate SPA; button interaction is covered by the
 * Workflows.test.tsx component test. Integration tests in
 * workflowsAdminRoute.integration.test.ts cover the full run-to-completion
 * path with a mock SandboxExecutor.
 *
 * Note on AUTO steps in E2E: the l1-friction-fix AUTO steps use shell-command
 * syntax (pnpm run …, scripts/…) that the OsProcessSandboxExecutor runs as a
 * Node.js script — they will fail with a syntax error (PAIN P84). This test
 * only asserts what happens before the first Activity executes: the route
 * returns {runId} and WorkflowRunRequested is emitted synchronously.
 */
import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers/admin.ts'

interface WorkflowSummary {
  id: string
  name: string
  trigger: { kind: string }
  version: number
}

interface TraceEvent {
  actor: string
  correlationId: string
  kind: string
  occurredAt: string
}

test.describe('Workflow admin API (17.exec.11)', () => {
  let adminToken: string

  test.beforeAll(async ({ request }) => {
    adminToken = await loginAsAdmin(request)
    expect(typeof adminToken).toBe('string')
  })

  test('GET /api/admin/workflows — unauthenticated returns 401', async ({ request }) => {
    const res = await request.get('/api/admin/workflows')
    expect(res.status()).toBe(401)
  })

  test('GET /api/admin/workflows — admin sees l1-friction-fix', async ({ request }) => {
    const res = await request.get('/api/admin/workflows', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(res.status()).toBe(200)
    const workflows = (await res.json()) as WorkflowSummary[]
    expect(Array.isArray(workflows)).toBe(true)
    const l1 = workflows.find(w => w.id === 'l1-friction-fix')
    expect(l1).toBeDefined()
    expect(l1?.name).toBe('L1 — Friction → Fix')
    expect(l1?.trigger.kind).toBe('manual')
  })

  test('POST /api/admin/workflows/:id/run — unknown workflow returns 404', async ({ request }) => {
    const res = await request.post('/api/admin/workflows/no-such-workflow/run', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(res.status()).toBe(404)
  })

  test('POST /api/admin/workflows/l1-friction-fix/run — returns {runId} and emits WorkflowRunRequested', async ({
    request,
  }) => {
    const triggerRes = await request.post('/api/admin/workflows/l1-friction-fix/run', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(triggerRes.status()).toBe(200)
    const body = (await triggerRes.json()) as { runId: string }
    expect(typeof body.runId).toBe('string')
    expect(body.runId.length).toBeGreaterThan(0)

    const runId = body.runId

    // WorkflowRunRequested is emitted synchronously before forkDetach — it must
    // appear in the trace immediately (no polling needed).
    const traceRes = await request.get('/api/admin/trace', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    expect(traceRes.status()).toBe(200)
    const events = (await traceRes.json()) as TraceEvent[]

    // makeCorrelationId is Brand.nominal — at runtime the stored value equals the
    // runId string verbatim (no prefix added). Safe to compare directly.
    const requested = events.filter(e => e.kind === 'WorkflowRunRequested' && e.correlationId === runId)
    expect(requested.length).toBeGreaterThanOrEqual(1)
    expect(requested[0]?.actor).toBe('host')
  })

  test('POST /api/admin/workflows/:id/run — unauthenticated returns 401', async ({ request }) => {
    const res = await request.post('/api/admin/workflows/l1-friction-fix/run')
    expect(res.status()).toBe(401)
  })
})
