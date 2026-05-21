/**
 * Acceptance test for Phase 17.0 — Workflow primitive domain layer.
 *
 * Validates the WorkflowValidator pure function (schema + cycle-detection + bounded-cost)
 * and the InMemoryWorkflowStore round-trip.
 */
import { Effect, ManagedRuntime, Option } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { validateWorkflow } from '../../src/domain/workflow.ts'
import { WorkflowStore, WorkflowValidationError } from '../../src/ports/driven/WorkflowStore.ts'

// ─── WorkflowValidator (pure) ─────────────────────────────────────────────────

describe('validateWorkflow', () => {
  const validWorkflow: Workflow = {
    authoredBy: 'alfred',
    createdAt: '2026-01-01T00:00:00.000Z',
    id: 'wf-valid',
    name: 'Valid Workflow',
    steps: [
      { command: 'pnpm loop:health', dependsOn: [], id: 'step-1', name: 'Collect metrics', type: 'AUTO' },
      {
        clues: ['successRate', 'latencyMs'],
        dependsOn: ['step-1'],
        id: 'step-2',
        name: 'Analyse trends',
        type: 'HYBRID',
      },
      {
        dependsOn: ['step-2'],
        id: 'step-3',
        judgeActor: 'alfred',
        name: 'Propose adjustment',
        promptTemplate: 'Based on {clues}, propose a workflow adjustment.',
        type: 'JUDGEMENT',
      },
    ],
    trigger: { eventKind: 'GoalCompleted', kind: 'event' },
    updatedAt: '2026-01-01T00:00:00.000Z',
    version: 1,
  }

  it('returns null for a structurally valid workflow', () => {
    expect(validateWorkflow(validWorkflow)).toBeNull()
  })

  it('returns null for a workflow with no steps (empty DAG)', () => {
    expect(validateWorkflow({ ...validWorkflow, steps: [] })).toBeNull()
  })

  it('returns null for a workflow with a single step and no dependencies', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [{ dependsOn: [], id: 'solo', name: 'Solo', type: 'AUTO' }],
    }
    expect(validateWorkflow(wf)).toBeNull()
  })

  it('detects duplicate step ids', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [
        { dependsOn: [], id: 'dup', name: 'First', type: 'AUTO' },
        { dependsOn: [], id: 'dup', name: 'Second', type: 'AUTO' },
      ],
    }
    const result = validateWorkflow(wf)
    expect(result).not.toBeNull()
    expect(result).toContain('dup')
  })

  it('detects dependsOn referencing an unknown step id', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [{ dependsOn: ['ghost'], id: 'a', name: 'A', type: 'AUTO' }],
    }
    const result = validateWorkflow(wf)
    expect(result).not.toBeNull()
    expect(result).toContain('ghost')
  })

  it('detects a direct cycle (a → b → a)', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [
        { dependsOn: ['b'], id: 'a', name: 'A', type: 'AUTO' },
        { dependsOn: ['a'], id: 'b', name: 'B', type: 'AUTO' },
      ],
    }
    const result = validateWorkflow(wf)
    expect(result).not.toBeNull()
    expect(result).toContain('cycle')
  })

  it('detects a three-node cycle (a → b → c → a)', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [
        { dependsOn: ['c'], id: 'a', name: 'A', type: 'AUTO' },
        { dependsOn: ['a'], id: 'b', name: 'B', type: 'AUTO' },
        { dependsOn: ['b'], id: 'c', name: 'C', type: 'AUTO' },
      ],
    }
    const result = validateWorkflow(wf)
    expect(result).not.toBeNull()
    expect(result).toContain('cycle')
  })

  it('accepts a diamond DAG (a→b, a→c, b→d, c→d) — not a cycle', () => {
    const wf: Workflow = {
      ...validWorkflow,
      steps: [
        { dependsOn: [], id: 'a', name: 'A', type: 'AUTO' },
        { dependsOn: ['a'], id: 'b', name: 'B', type: 'AUTO' },
        { dependsOn: ['a'], id: 'c', name: 'C', type: 'AUTO' },
        { dependsOn: ['b', 'c'], id: 'd', name: 'D', type: 'AUTO' },
      ],
    }
    expect(validateWorkflow(wf)).toBeNull()
  })
})

// ─── InMemoryWorkflowStore + validator integration ────────────────────────────

describe('InMemoryWorkflowStore integration', () => {
  const layer = InMemoryWorkflowStore.layer
  const rt = ManagedRuntime.make(layer)

  const run = <A>(effect: Effect.Effect<A, unknown, WorkflowStore>) => rt.runPromise(effect)

  const workflow: Workflow = {
    authoredBy: 'alfred',
    createdAt: '2026-01-01T00:00:00.000Z',
    id: 'wf-integration',
    name: 'Integration Workflow',
    steps: [
      { command: 'pnpm test', dependsOn: [], id: 'collect', name: 'Collect', type: 'AUTO' },
      { clues: ['coverage'], dependsOn: ['collect'], id: 'analyse', name: 'Analyse', type: 'HYBRID' },
    ],
    trigger: { kind: 'cron', schedule: '0 0 * * *' },
    updatedAt: '2026-01-01T00:00:00.000Z',
    version: 1,
  }

  it('save + get returns the stored workflow', async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkflowStore
        yield* store.save(workflow)
        const result = yield* store.get(workflow.id)
        expect(Option.isSome(result)).toBe(true)
        if (Option.isSome(result)) {
          expect(result.value.name).toBe(workflow.name)
        }
      }),
    )
  })

  it('save with a cyclic workflow fails with WorkflowValidationError — not a Defect', async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkflowStore
        const cyclic: Workflow = {
          ...workflow,
          id: 'wf-cyclic',
          steps: [
            { dependsOn: ['y'], id: 'x', name: 'X', type: 'AUTO' },
            { dependsOn: ['x'], id: 'y', name: 'Y', type: 'AUTO' },
          ],
        }
        const err = yield* Effect.flip(store.save(cyclic))
        expect(err).toBeInstanceOf(WorkflowValidationError)
        expect((err as WorkflowValidationError).reason).toContain('cycle')
      }),
    )
  })

  it('fitness recorded on a run is reflected in listRuns', async () => {
    await run(
      Effect.gen(function* () {
        const store = yield* WorkflowStore
        yield* store.save(workflow)
        yield* store.saveRun({
          id: 'run-fitness-test',
          startedAt: '2026-01-01T00:00:00.000Z',
          status: 'running',
          version: 1,
          workflowId: workflow.id,
        })
        yield* store.recordFitness('run-fitness-test', {
          costPerRun: 500,
          georgesAcceptanceRate: 0.8,
          latencyMs: 300,
          successRate: 1.0,
        })
        const runs = yield* store.listRuns(workflow.id)
        const updated = runs.find(r => r.id === 'run-fitness-test')
        expect(updated?.status).toBe('completed')
        expect(updated?.fitness?.successRate).toBe(1.0)
      }),
    )
  })
})
