/**
 * 17.exec.12 — Acceptance test: durable WorkflowRun replay-dedup.
 *
 * Proves that re-running a workflow with the same runId against the same
 * SQLite state (simulating a process restart) does not produce duplicate
 * step events in the EventStore. Activity checkpointing in ClusterWorkflowEngine
 * + content-hash idempotency in SqliteEventStore together enforce this.
 */
import { Effect, Layer } from 'effect'
import { ClusterWorkflowEngine, SingleRunner } from 'effect/unstable/cluster'
import * as SqliteClientLib from '@effect/sql-sqlite-node/SqliteClient'
import { describe, expect, it } from '@effect/vitest'
import { EffectWorkflowRunner } from '../../src/adapters/driven/EffectWorkflowRunner.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { SqliteEventStore } from '../../src/adapters/driven/SqliteEventStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { Workflow } from '../../src/domain/workflow.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../../src/ports/driven/WorkflowStore.ts'

// Unique per test-process invocation; /tmp is cleaned between CI runs.
const STAMP = String(process.hrtime.bigint())
const EVENTS_DB = `/tmp/wf-durable-events-${STAMP}.db`
const WORKFLOWS_DB = `/tmp/wf-durable-workflows-${STAMP}.db`

const testWorkflow: Workflow = {
  authoredBy: 'test',
  createdAt: '2026-01-01T00:00:00.000Z',
  id: 'wf-durable-test',
  name: 'Durable Test Workflow',
  steps: [
    { command: 'echo a', dependsOn: [], id: 'step-a', name: 'Step A', type: 'AUTO' },
    { command: 'echo b', dependsOn: ['step-a'], id: 'step-b', name: 'Step B', type: 'AUTO' },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: 1,
}

// Each call builds a fresh layer composition pointing at the same SQLite files.
// Calling makeLayer() twice with the same DB paths simulates a process restart.
const makeLayer = () => {
  const eventStoreLayer = Layer.orDie(SqliteEventStore.layer(EVENTS_DB))
  const workflowStoreLayer = InMemoryWorkflowStore.layer
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const workflowEngineLayer = ClusterWorkflowEngine.layer.pipe(
    Layer.provide(Layer.orDie(SingleRunner.layer({ runnerStorage: 'memory' }))),
    Layer.provide(SqliteClientLib.layer({ filename: WORKFLOWS_DB })),
  )
  const runnerLayer = EffectWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(InMemoryHostStepRegistry.layer({})),
    Layer.provide(workflowEngineLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(runnerLayer, eventStoreLayer, workflowStoreLayer)
}

describe('WorkflowRun durable replay-dedup (17.exec.12)', () => {
  it.effect('second run with same runId produces no duplicate step events', () =>
    Effect.gen(function* () {
      const RUN_ID = 'durable-run-001'

      // Run 1: fresh layer → workflow to completion → layer disposes (process end)
      yield* Effect.gen(function* () {
        const store = yield* WorkflowStore
        const runner = yield* WorkflowRunner
        yield* store.save(testWorkflow)
        const run1 = yield* runner.run(testWorkflow, RUN_ID)
        expect(run1.status).toBe('completed')
      }).pipe(Effect.provide(makeLayer()))

      // Run 2: new layer instance on the same SQLite files (process restart)
      const stepCompletedCount = yield* Effect.gen(function* () {
        const store = yield* WorkflowStore
        const runner = yield* WorkflowRunner
        const eventStore = yield* EventStore
        yield* store.save(testWorkflow)
        const run2 = yield* runner.run(testWorkflow, RUN_ID)
        // The durable runner must not re-execute steps already completed in Run 1.
        // A failed run here means the dedup path broke, not just that step counts changed.
        expect(run2.status).toBe('completed')
        const events = yield* eventStore.query({})
        return events.filter(e => e.kind === EventKind.WorkflowStepCompleted).length
      }).pipe(Effect.provide(makeLayer()))

      // Each of the 2 steps must appear exactly once — no replay duplication.
      expect(stepCompletedCount).toBe(testWorkflow.steps.length)
    }),
  )
})
