import { Effect, Schema } from 'effect'
import {
  EventKind,
  WorkflowRunCompletedPayload,
  WorkflowRunFailedPayload,
  WorkflowRunStartedPayload,
} from '../../../domain/events.ts'
import type { AdminQueryError } from '../../../ports/driving/AdminQuery.ts'
import type { WorkflowRunSummary } from '../../../ports/driving/AdminQuery.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'

export const projectWorkflowRuns = (
  toAdminQueryError: (cause: unknown) => AdminQueryError,
): Effect.Effect<readonly WorkflowRunSummary[], AdminQueryError, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const events = yield* store
      .query({
        kind: [
          EventKind.WorkflowRunStarted,
          EventKind.WorkflowRunCompleted,
          EventKind.WorkflowRunFailed,
          EventKind.WorkflowRunCancelled,
        ],
      })
      .pipe(Effect.mapError(toAdminQueryError))

    const runs = new Map<string, WorkflowRunSummary>()
    for (const e of events) {
      if (e.kind === EventKind.WorkflowRunStarted) {
        const p = yield* Schema.decodeUnknownEffect(WorkflowRunStartedPayload)(e.payload).pipe(
          Effect.mapError(toAdminQueryError),
        )
        runs.set(p.runId, {
          runId: p.runId,
          startedAt: e.occurredAt,
          status: 'running',
          version: p.version,
          workflowId: p.workflowId,
        })
      } else if (e.kind === EventKind.WorkflowRunCompleted) {
        const p = yield* Schema.decodeUnknownEffect(WorkflowRunCompletedPayload)(e.payload).pipe(
          Effect.mapError(toAdminQueryError),
        )
        const existing = runs.get(p.runId)
        if (existing !== undefined) {
          runs.set(p.runId, { ...existing, durationMs: p.durationMs, status: 'completed', stepCount: p.stepCount })
        }
      } else if (e.kind === EventKind.WorkflowRunFailed) {
        const p = yield* Schema.decodeUnknownEffect(WorkflowRunFailedPayload)(e.payload).pipe(
          Effect.mapError(toAdminQueryError),
        )
        const existing = runs.get(p.runId)
        if (existing !== undefined) {
          runs.set(p.runId, {
            ...existing,
            durationMs: p.durationMs,
            error: p.error,
            ...(p.failedStepId !== undefined ? { failedStepId: p.failedStepId } : {}),
            status: 'failed',
          })
        }
      } else {
        // WorkflowRunCancelled — mark as cancelled if we have a started entry
        const payload = e.payload as { runId?: string }
        if (typeof payload?.runId === 'string') {
          const existing = runs.get(payload.runId)
          if (existing !== undefined) {
            runs.set(payload.runId, { ...existing, status: 'cancelled' })
          }
        }
      }
    }
    return [...runs.values()]
  })
