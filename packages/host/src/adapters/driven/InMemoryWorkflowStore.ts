import { Clock, Effect, Layer, Option, Ref } from 'effect'
import { validateWorkflow } from '../../domain/workflow.ts'
import type { FitnessVector, Workflow, WorkflowRun, WorkflowVersion } from '../../domain/workflow.ts'
import { WorkflowStore, WorkflowValidationError } from '../../ports/driven/WorkflowStore.ts'

export const InMemoryWorkflowStore = {
  layer: Layer.effect(
    WorkflowStore,
    Effect.gen(function* () {
      const workflows = yield* Ref.make<readonly Workflow[]>([])
      const versions = yield* Ref.make<readonly WorkflowVersion[]>([])
      const runs = yield* Ref.make<readonly WorkflowRun[]>([])

      const nowIso = Effect.map(Clock.currentTimeMillis, ms => new Date(ms).toISOString())

      return WorkflowStore.of({
        get: (id: string) =>
          Effect.gen(function* () {
            const all = yield* Ref.get(workflows)
            const found = all.find(w => w.id === id)
            return found !== undefined ? Option.some(found) : Option.none()
          }),

        getVersion: (id: string, version: number) =>
          Effect.gen(function* () {
            const allVersions = yield* Ref.get(versions)
            const archived = allVersions.find(v => v.workflowId === id && v.version === version)
            if (archived !== undefined) {
              return Option.some(archived)
            }
            const current = (yield* Ref.get(workflows)).find(w => w.id === id && w.version === version)
            if (current === undefined) {
              return Option.none()
            }
            const archivedAt = yield* nowIso
            return Option.some<WorkflowVersion>({
              archivedAt,
              definition: current,
              version: current.version,
              workflowId: current.id,
            })
          }),

        listAll: () => Ref.get(workflows),

        listRuns: (workflowId: string) =>
          Effect.gen(function* () {
            const all = yield* Ref.get(runs)
            return all.filter(r => r.workflowId === workflowId)
          }),

        recordFitness: (runId: string, fitness: FitnessVector) =>
          Ref.update(runs, rs => rs.map(r => (r.id === runId ? { ...r, fitness, status: 'completed' as const } : r))),

        save: (workflow: Workflow) =>
          Effect.gen(function* () {
            const violation = validateWorkflow(workflow)
            if (violation !== null) {
              return yield* Effect.fail(new WorkflowValidationError({ reason: violation }))
            }
            const archivedAt = yield* nowIso
            const existing = yield* Ref.get(workflows)
            const current = existing.find(w => w.id === workflow.id)
            if (current !== undefined) {
              const snapshot: WorkflowVersion = {
                archivedAt,
                definition: current,
                version: current.version,
                workflowId: current.id,
              }
              yield* Ref.update(versions, vs => [...vs, snapshot])
            }
            yield* Ref.set(workflows, [...existing.filter(w => w.id !== workflow.id), workflow])
            const versionRecord: WorkflowVersion = {
              archivedAt,
              definition: workflow,
              version: workflow.version,
              workflowId: workflow.id,
            }
            return versionRecord
          }),

        saveRun: (run: WorkflowRun) =>
          Effect.gen(function* () {
            yield* Ref.update(runs, rs => [...rs, run])
            return run
          }),
      })
    }),
  ),
}
