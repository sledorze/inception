/**
 * Smoke test for domain/eventBodies.ts — confirms every HTTP body schema
 * decodes a representative payload. Functional coverage of these schemas
 * happens implicitly in route tests; this file exists so the modularity
 * ratchet (P85 split out of events.ts) doesn't trip the coverage-map check.
 */
import { Effect, Schema } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import {
  AlfredAnalyzeBody,
  AmendAgentMdBody,
  FlagExchangeBody,
  RejectGoalBody,
  RenameConversationBody,
  RespondBody,
  SubmitGoalBody,
  WorkflowRunBody,
} from '../../src/domain/eventBodies.ts'

describe('eventBodies — schema decode smoke', () => {
  const decodes = <A, I>(schema: Schema.Schema<A, I>, raw: unknown, label: string) =>
    it.effect(`${label} accepts a representative payload`, () =>
      Effect.gen(function* () {
        const result = yield* Schema.decodeUnknownEffect(schema)(raw)
        expect(result).toBeDefined()
      }),
    )

  decodes(SubmitGoalBody, { goal: 'do x', handleId: 'h-1' }, 'SubmitGoalBody')
  decodes(RejectGoalBody, { reason: 'no' }, 'RejectGoalBody')
  decodes(RespondBody, { answer: 'ok', correlationId: 'c-1' }, 'RespondBody')
  decodes(FlagExchangeBody, { note: 'odd', severity: 'observation' }, 'FlagExchangeBody')
  decodes(AmendAgentMdBody, { content: '...', rationale: '...' }, 'AmendAgentMdBody')
  decodes(AlfredAnalyzeBody, { hint: 'check tools' }, 'AlfredAnalyzeBody')
  decodes(RenameConversationBody, { title: 'New name' }, 'RenameConversationBody')
  decodes(WorkflowRunBody, {}, 'WorkflowRunBody')
})
