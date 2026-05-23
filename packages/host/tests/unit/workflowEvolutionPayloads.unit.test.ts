/**
 * Smoke test for domain/workflowEvolutionPayloads (17.3, P85 split out of events.ts).
 * Functional coverage of these schemas happens implicitly in proposeWorkflowEdit /
 * reviewWorkflowEdits / checkFitnessDrift tests; this file exists so the modularity
 * ratchet's coverage-map gate (every domain module imported by a test) stays green.
 */
import { Effect, Schema } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import {
  FitnessDriftPayload,
  WorkflowEditApprovedPayload,
  WorkflowEditProposedPayload,
  WorkflowEditRejectedPayload,
} from '../../src/domain/workflowEvolutionPayloads.ts'

describe('workflowEvolutionPayloads — schema decode smoke', () => {
  const decodes = <A, I>(schema: Schema.Schema<A, I>, raw: unknown, label: string) =>
    it.effect(`${label} accepts a representative payload`, () =>
      Effect.gen(function* () {
        const result = yield* Schema.decodeUnknownEffect(schema)(raw)
        expect(result).toBeDefined()
      }),
    )

  decodes(
    WorkflowEditProposedPayload,
    { definition: '{}', evidenceCorrelationIds: ['c-1'], rationale: 'r', workflowId: 'w' },
    'WorkflowEditProposedPayload',
  )
  decodes(
    WorkflowEditApprovedPayload,
    { newVersion: 2, proposalId: 'p', workflowId: 'w' },
    'WorkflowEditApprovedPayload',
  )
  decodes(WorkflowEditRejectedPayload, { proposalId: 'p', reason: 'no' }, 'WorkflowEditRejectedPayload')
  decodes(
    FitnessDriftPayload,
    { correlation: 0.1, proxy: 'successRate', sampleSize: 50, threshold: 0.5, workflowId: 'w' },
    'FitnessDriftPayload',
  )
})
