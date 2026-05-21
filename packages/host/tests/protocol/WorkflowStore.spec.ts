/**
 * Protocol contract test for the WorkflowStore port.
 * Parametrised over all bound adapters — Liskov substitution proven by test, not intent (§2.13).
 */
import type { Layer } from 'effect'
import { Effect, ManagedRuntime, Option } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import type { Workflow, WorkflowRun } from '../../src/domain/workflow.ts'
import { WorkflowStore, WorkflowValidationError } from '../../src/ports/driven/WorkflowStore.ts'

const baseWorkflow = (): Workflow => ({
  authoredBy: 'alfred',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-001',
  name: 'Test Workflow',
  steps: [
    { command: 'echo hello', dependsOn: [], id: 'step-a', name: 'Step A', type: 'AUTO' },
    { clues: ['metric-x'], dependsOn: ['step-a'], id: 'step-b', name: 'Step B', type: 'HYBRID' },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
})

const baseRun = (): WorkflowRun => ({
  id: 'run-001',
  startedAt: '2026-01-01T00:00:00.000Z',
  status: 'running',
  version: 1,
  workflowId: 'wf-001',
})

function runContract(name: string, makeLayer: () => Layer.Layer<WorkflowStore>) {
  describe(name, () => {
    let rt: ManagedRuntime.ManagedRuntime<WorkflowStore, never>

    beforeEach(() => {
      rt = ManagedRuntime.make(makeLayer())
    })

    afterEach(() => rt.dispose())

    const run = <A>(effect: Effect.Effect<A, unknown, WorkflowStore>) => rt.runPromise(effect)

    describe('save + get round-trip', () => {
      it('saved workflow is retrievable by id', async () => {
        const wf = baseWorkflow()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf)
            const result = yield* store.get(wf.id)
            expect(Option.isSome(result)).toBe(true)
            if (Option.isSome(result)) {
              expect(result.value.id).toBe(wf.id)
              expect(result.value.name).toBe(wf.name)
            }
          }),
        )
      })

      it('get returns None for unknown id', async () => {
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const result = yield* store.get('nonexistent')
            expect(Option.isNone(result)).toBe(true)
          }),
        )
      })

      it('save returns a WorkflowVersion record', async () => {
        const wf = baseWorkflow()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const version = yield* store.save(wf)
            expect(version.workflowId).toBe(wf.id)
            expect(version.version).toBe(wf.version)
          }),
        )
      })
    })

    describe('versioning', () => {
      it('re-saving with bumped version archives the previous definition', async () => {
        const v1 = { ...baseWorkflow(), version: 1 }
        const v2 = { ...baseWorkflow(), name: 'Updated Workflow', version: 2 }
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(v1)
            yield* store.save(v2)
            const archived = yield* store.getVersion(v1.id, 1)
            expect(Option.isSome(archived)).toBe(true)
            const current = yield* store.get(v1.id)
            expect(Option.isSome(current)).toBe(true)
            if (Option.isSome(current)) {
              expect(current.value.version).toBe(2)
              expect(current.value.name).toBe('Updated Workflow')
            }
          }),
        )
      })

      it('getVersion returns None for a version that was never saved', async () => {
        const wf = baseWorkflow()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf)
            const result = yield* store.getVersion(wf.id, 99)
            expect(Option.isNone(result)).toBe(true)
          }),
        )
      })
    })

    describe('listAll', () => {
      it('returns all saved workflows', async () => {
        const wf1 = { ...baseWorkflow(), id: 'wf-A' }
        const wf2 = { ...baseWorkflow(), id: 'wf-B' }
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf1)
            yield* store.save(wf2)
            const all = yield* store.listAll()
            expect(all.length).toBeGreaterThanOrEqual(2)
            expect(all.some(w => w.id === 'wf-A')).toBe(true)
            expect(all.some(w => w.id === 'wf-B')).toBe(true)
          }),
        )
      })
    })

    describe('runs', () => {
      it('saveRun + listRuns round-trip', async () => {
        const wf = baseWorkflow()
        const runRecord = baseRun()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf)
            yield* store.saveRun(runRecord)
            const runs = yield* store.listRuns(wf.id)
            expect(runs.length).toBe(1)
            expect(runs[0]?.id).toBe(runRecord.id)
          }),
        )
      })

      it('listRuns filters by workflowId', async () => {
        const wf1 = { ...baseWorkflow(), id: 'wf-X' }
        const wf2 = { ...baseWorkflow(), id: 'wf-Y' }
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf1)
            yield* store.save(wf2)
            yield* store.saveRun({ ...baseRun(), id: 'run-x', workflowId: 'wf-X' })
            yield* store.saveRun({ ...baseRun(), id: 'run-y', workflowId: 'wf-Y' })
            const runs = yield* store.listRuns('wf-X')
            expect(runs.every(r => r.workflowId === 'wf-X')).toBe(true)
            expect(runs.length).toBe(1)
          }),
        )
      })

      it('recordFitness sets fitness on a run and marks it completed', async () => {
        const wf = baseWorkflow()
        const runRecord = baseRun()
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            yield* store.save(wf)
            yield* store.saveRun(runRecord)
            yield* store.recordFitness(runRecord.id, {
              costPerRun: 1200,
              georgesAcceptanceRate: 0.9,
              latencyMs: 800,
              successRate: 0.95,
            })
            const runs = yield* store.listRuns(wf.id)
            const updated = runs.find(r => r.id === runRecord.id)
            expect(updated?.status).toBe('completed')
            expect(updated?.fitness?.successRate).toBe(0.95)
          }),
        )
      })
    })

    describe('validation', () => {
      it('save rejects a workflow with a cycle in dependsOn', async () => {
        const cyclic: Workflow = {
          ...baseWorkflow(),
          steps: [
            { dependsOn: ['b'], id: 'a', name: 'A', type: 'AUTO' },
            { dependsOn: ['a'], id: 'b', name: 'B', type: 'AUTO' },
          ],
        }
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const err = yield* Effect.flip(store.save(cyclic))
            expect(err).toBeInstanceOf(WorkflowValidationError)
          }),
        )
      })

      it('save rejects a workflow with duplicate step ids', async () => {
        const duped: Workflow = {
          ...baseWorkflow(),
          steps: [
            { dependsOn: [], id: 'dup', name: 'A', type: 'AUTO' },
            { dependsOn: [], id: 'dup', name: 'B', type: 'AUTO' },
          ],
        }
        await run(
          Effect.gen(function* () {
            const store = yield* WorkflowStore
            const err = yield* Effect.flip(store.save(duped))
            expect(err).toBeInstanceOf(WorkflowValidationError)
          }),
        )
      })
    })
  })
}

// ─── adapter registrations ────────────────────────────────────────────────────

runContract('InMemoryWorkflowStore', () => InMemoryWorkflowStore.layer)
