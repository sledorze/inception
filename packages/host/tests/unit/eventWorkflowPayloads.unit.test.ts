/**
 * Smoke test for domain/eventWorkflowPayloads (S17, P85 split out of events.ts).
 * Deep coverage of these schemas happens in the workflow integration tests; this file
 * exists so the modularity ratchet's coverage-map gate stays green.
 */
import { Effect, Schema } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import {
  WorkflowRunStartedPayload,
  WorkflowStepAwaitingConnectivityPayload,
  WorkflowStepCompletedPayload,
  WorkflowStepFailedPayload,
  WorkflowStepStartedPayload,
} from '../../src/domain/eventWorkflowPayloads.ts'

describe('eventWorkflowPayloads — schema decode smoke', () => {
  const decodes = <A, I>(schema: Schema.Schema<A, I>, raw: unknown, label: string) =>
    it.effect(`${label} accepts a representative payload`, () =>
      Effect.gen(function* () {
        const result = yield* Schema.decodeUnknownEffect(schema)(raw)
        expect(result).toBeDefined()
      }),
    )

  decodes(WorkflowRunStartedPayload, { runId: 'r-1', version: 1, workflowId: 'wf' }, 'WorkflowRunStartedPayload')
  decodes(
    WorkflowStepStartedPayload,
    { runId: 'r-1', stepId: 's-1', stepType: 'AUTO', workflowId: 'wf' },
    'WorkflowStepStartedPayload',
  )
  decodes(
    WorkflowStepCompletedPayload,
    { durationMs: 100, runId: 'r-1', stepId: 's-1', workflowId: 'wf' },
    'WorkflowStepCompletedPayload',
  )
  decodes(
    WorkflowStepFailedPayload,
    { durationMs: 50, error: 'oops', runId: 'r-1', stepId: 's-1', workflowId: 'wf' },
    'WorkflowStepFailedPayload',
  )
  decodes(
    WorkflowStepAwaitingConnectivityPayload,
    { elapsedMs: 31000, runId: 'r-1', stepId: 's-1', workflowId: 'wf' },
    'WorkflowStepAwaitingConnectivityPayload',
  )
})
