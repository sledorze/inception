/**
 * Unit tests for application/proposeWorkflowEdit (17.3 slice B).
 *
 * Covers:
 *  1. happy path — emits WorkflowEditProposed with the actor's identity
 *  2. validateWorkflow violations are returned as failures (not Defects)
 *  3. evidenceCorrelationIds is required (length >= 1)
 *  4. workflow must exist in the store
 *  5. L2.8 cooldown blocks re-proposal within 24h of rejection on (workflowId, actor)
 */
import { Clock, Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { proposeWorkflowEdit } from '../../src/application/proposeWorkflowEdit.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const baseWorkflow: Workflow = {
  authoredBy: 'alfred',
  createdAt: '2026-05-22T12:00:00.000Z',
  id: 'wf-test',
  name: 'Test workflow',
  steps: [{ dependsOn: [], id: 's1', name: 'first', type: 'AUTO' }],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-22T12:00:00.000Z',
  version: 1,
}

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryWorkflowStore.layerWithSeed([baseWorkflow]))

describe('proposeWorkflowEdit', () => {
  it.effect('emits WorkflowEditProposed and returns the proposalId on success', () =>
    Effect.gen(function* () {
      const result = yield* proposeWorkflowEdit({
        evidenceCorrelationIds: ['corr-abc'],
        rationale: 'Rebalance step dependency for parallelism',
        workflow: { ...baseWorkflow, name: 'Test workflow (edited)' },
      })
      expect(result.proposalId).toMatch(/^[0-9a-f]{64}$/)

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.WorkflowEditProposed] }).pipe(Effect.orDie)
      expect(events.length).toBe(1)
      const evt = events[0]!
      expect(evt.contentHash).toBe(result.proposalId)
      const payload = evt.payload as {
        workflowId: string
        rationale: string
        evidenceCorrelationIds: readonly string[]
      }
      expect(payload.workflowId).toBe('wf-test')
      expect(payload.rationale).toBe('Rebalance step dependency for parallelism')
      expect(payload.evidenceCorrelationIds).toEqual(['corr-abc'])
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('fails when validateWorkflow finds a structural violation (duplicate step id)', () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(
        proposeWorkflowEdit({
          evidenceCorrelationIds: ['corr-abc'],
          rationale: 'Trying to add a duplicate step',
          workflow: {
            ...baseWorkflow,
            steps: [
              { dependsOn: [], id: 's1', name: 'first', type: 'AUTO' },
              { dependsOn: [], id: 's1', name: 'dupe', type: 'AUTO' },
            ],
          },
        }),
      )
      expect(err.message).toContain('workflow invariant violated')
      expect(err.message).toContain('duplicate step id')
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('fails when evidenceCorrelationIds is empty', () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(
        proposeWorkflowEdit({
          evidenceCorrelationIds: [],
          rationale: 'No evidence given',
          workflow: baseWorkflow,
        }),
      )
      expect(err.message).toContain('evidenceCorrelationId')
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('fails when the workflow does not exist in the store', () =>
    Effect.gen(function* () {
      const err = yield* Effect.flip(
        proposeWorkflowEdit({
          evidenceCorrelationIds: ['corr-abc'],
          rationale: 'editing a phantom',
          workflow: { ...baseWorkflow, id: 'wf-does-not-exist' },
        }),
      )
      expect(err.message).toContain("workflow 'wf-does-not-exist' not found")
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('L2.8 cooldown blocks re-proposal within 24h after a rejection', () =>
    Effect.gen(function* () {
      const store = yield* EventStore

      // 1) Emit a proposal so we have a contentHash to reference.
      const first = yield* proposeWorkflowEdit({
        evidenceCorrelationIds: ['corr-1'],
        rationale: 'first attempt',
        workflow: baseWorkflow,
      })

      // 2) Stamp a rejection at "now" (within the 24-h window).
      const nowIso = new Date(yield* Clock.currentTimeMillis).toISOString()
      yield* store
        .append({
          actor: 'claude',
          correlationId: 'bootstrap-correlation',
          kind: EventKind.WorkflowEditRejected,
          occurredAt: nowIso,
          payload: { proposalId: first.proposalId, reason: 'not ready' },
          schemaV: 1,
          sessionId: 'bootstrap',
          storyRef: 'S17',
          tenantId: 'default',
        })
        .pipe(Effect.orDie)

      // 3) Second proposal on the same workflowId by the same actor (default: 'georges') must be blocked.
      const err = yield* Effect.flip(
        proposeWorkflowEdit({
          evidenceCorrelationIds: ['corr-2'],
          rationale: 'second attempt',
          workflow: baseWorkflow,
        }),
      )
      expect(err.message).toContain('L2.8 cooldown active')
      expect(err.message).toContain('wf-test')
    }).pipe(Effect.provide(baseLayer)),
  )
})
