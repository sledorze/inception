import { Effect, Layer, Random } from 'effect'
import type { StoredEvent } from '../../ports/driven/EventStore.ts'
import { TriggerBus } from '../../ports/driven/TriggerBus.ts'
import { WorkflowRunner } from '../../ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../ports/driven/WorkflowStore.ts'

export const InMemoryTriggerBus = {
  layer: Layer.effect(
    TriggerBus,
    Effect.gen(function* () {
      const workflowStore = yield* WorkflowStore
      const runner = yield* WorkflowRunner

      return TriggerBus.of({
        dispatch: (event: StoredEvent) =>
          Effect.gen(function* () {
            const all = yield* workflowStore.listAll().pipe(Effect.orDie)
            const matching = all.filter(w => w.trigger.kind === 'event' && w.trigger.eventKind === event.kind)

            const runIds: string[] = []
            for (const workflow of matching) {
              const runId = yield* Random.nextUUIDv4
              const run = yield* runner.run(workflow, runId).pipe(Effect.orDie)
              runIds.push(run.id)
            }

            return runIds
          }),
      })
    }),
  ),
}
