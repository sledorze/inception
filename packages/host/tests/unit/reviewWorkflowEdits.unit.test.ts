/**
 * Unit tests for application/reviewWorkflowEdits (17.3 slice B).
 *
 * Covers:
 *  1. listPendingWorkflowEdits — excludes approved + rejected
 *  2. approveWorkflowEdit — saves the new definition (bumps version) + emits WorkflowEditApproved
 *  3. rejectWorkflowEdit — emits WorkflowEditRejected with reason
 */
import { Effect, Layer, Option } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { proposeWorkflowEdit } from '../../src/application/proposeWorkflowEdit.ts'
import {
  approveWorkflowEdit,
  listPendingWorkflowEdits,
  rejectWorkflowEdit,
} from '../../src/application/reviewWorkflowEdits.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

const baseWorkflow: Workflow = {
  authoredBy: 'alfred',
  createdAt: '2026-05-22T12:00:00.000Z',
  id: 'wf-review',
  name: 'Review test workflow',
  steps: [{ dependsOn: [], id: 's1', name: 'first', type: 'AUTO' }],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-22T12:00:00.000Z',
  version: 1,
}

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryWorkflowStore.layerWithSeed([baseWorkflow]))

describe('reviewWorkflowEdits', () => {
  it.effect('listPendingWorkflowEdits returns the proposal then drops it after approve/reject', () =>
    Effect.gen(function* () {
      const { proposalId } = yield* proposeWorkflowEdit({
        evidenceCorrelationIds: ['c-1'],
        rationale: 'rename for clarity',
        workflow: { ...baseWorkflow, name: 'renamed' },
      })

      const before = yield* listPendingWorkflowEdits
      expect(before.map(e => e.contentHash)).toEqual([proposalId])

      yield* rejectWorkflowEdit(proposalId, 'not now')

      const after = yield* listPendingWorkflowEdits
      expect(after).toEqual([])
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('approveWorkflowEdit saves the new definition (version 2) + emits WorkflowEditApproved', () =>
    Effect.gen(function* () {
      const { proposalId } = yield* proposeWorkflowEdit({
        evidenceCorrelationIds: ['c-1'],
        rationale: 'add second step',
        workflow: {
          ...baseWorkflow,
          steps: [
            { dependsOn: [], id: 's1', name: 'first', type: 'AUTO' },
            { dependsOn: ['s1'], id: 's2', name: 'second', type: 'AUTO' },
          ],
        },
      })

      const result = yield* approveWorkflowEdit(proposalId)
      expect(result.newVersion).toBe(2)
      expect(result.workflowId).toBe('wf-review')

      const workflowStore = yield* WorkflowStore
      const current = yield* workflowStore.get('wf-review').pipe(Effect.orDie)
      expect(Option.isSome(current)).toBe(true)
      if (Option.isSome(current)) {
        expect(current.value.steps.map(s => s.id)).toEqual(['s1', 's2'])
        expect(current.value.version).toBe(2)
      }

      const store = yield* EventStore
      const approvals = yield* store.query({ kind: [EventKind.WorkflowEditApproved] }).pipe(Effect.orDie)
      expect(approvals.length).toBe(1)
      expect(approvals[0]?.actor).toBe('claude')
      const payload = approvals[0]?.payload as { newVersion: number; proposalId: string }
      expect(payload.newVersion).toBe(2)
      expect(payload.proposalId).toBe(proposalId)
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('rejectWorkflowEdit emits WorkflowEditRejected with the supplied reason', () =>
    Effect.gen(function* () {
      const { proposalId } = yield* proposeWorkflowEdit({
        evidenceCorrelationIds: ['c-1'],
        rationale: 'no-op rename',
        workflow: { ...baseWorkflow, name: 'rejected attempt' },
      })

      yield* rejectWorkflowEdit(proposalId, 'too aggressive')

      const store = yield* EventStore
      const rejections = yield* store.query({ kind: [EventKind.WorkflowEditRejected] }).pipe(Effect.orDie)
      expect(rejections.length).toBe(1)
      expect(rejections[0]?.actor).toBe('claude')
      const payload = rejections[0]?.payload as { proposalId: string; reason: string }
      expect(payload.proposalId).toBe(proposalId)
      expect(payload.reason).toBe('too aggressive')
    }).pipe(Effect.provide(baseLayer)),
  )
})
