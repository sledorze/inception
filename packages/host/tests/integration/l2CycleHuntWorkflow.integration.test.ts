/**
 * L2 Cycle-Hunt workflow — end-to-end execution (TODO 17.5).
 *
 * Drives the seed L2 workflow through `InMemoryWorkflowRunner` against a
 * fixture `GitLog` and asserts the AUTO step dispatches through the
 * `HostStepRegistry`:
 *
 *  - Fresh hunt (5 days ago, threshold 14) → AUTO passes; the runner emits
 *    `WorkflowStepStarted` + `WorkflowStepCompleted` for the AUTO step.
 *  - Stale hunt (20 days ago) → AUTO step fails with `HostStepError`;
 *    WorkflowStepFailed + WorkflowRunFailed are emitted (guard fires).
 */
import { DateTime, Duration, Effect, Layer } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryGitLog } from '../../src/adapters/driven/InMemoryGitLog.ts'
import { InMemoryHostStepRegistry } from '../../src/adapters/driven/InMemoryHostStepRegistry.ts'
import { InMemorySandboxExecutor } from '../../src/adapters/driven/InMemorySandboxExecutor.ts'
import { InMemoryWorkflowRunner } from '../../src/adapters/driven/InMemoryWorkflowRunner.ts'
import { InMemoryFitnessLedger } from '../../src/adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryWorkflowStore } from '../../src/adapters/driven/InMemoryWorkflowStore.ts'
import { L2_RECENCY_KEY, l2RecencyAutoStep } from '../../src/application/l2RecencyAutoStep.ts'
import { EventKind } from '../../src/domain/events.ts'
import { makeCorrelationId } from '../../src/domain/ids.ts'
import { makeL2CycleHuntWorkflow } from '../../src/runtime/workflows/l2CycleHuntWorkflow.ts'
import { CurrentCorrelationId } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { GitLog, type GitCommitInfo } from '../../src/ports/driven/GitLog.ts'
import { WorkflowRunner } from '../../src/ports/driven/WorkflowRunner.ts'

const NOW = DateTime.makeUnsafe(100 * 86_400_000)

const huntCommit = (daysAgo: number): GitCommitInfo => {
  const dt = DateTime.subtractDuration(NOW, Duration.days(daysAgo))
  return {
    body: 'feat(hunt): fixture',
    date: DateTime.formatIso(dt),
    sha: 'fix12345',
    unixTs: Math.floor(DateTime.toEpochMillis(dt) / 1000),
  }
}

const makeLayer = (commits: readonly GitCommitInfo[]) => {
  const eventStoreLayer = InMemoryEventStore.layer
  const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed([makeL2CycleHuntWorkflow()])
  const sandboxLayer = InMemorySandboxExecutor.layer({ exitCode: 0, stderrHash: '', stdoutHash: '' })
  const gitLogLayer = InMemoryGitLog.layer(commits)
  const registryLayer = Layer.unwrap(
    Effect.gen(function* () {
      const gitLog = yield* GitLog
      return InMemoryHostStepRegistry.layer({
        [L2_RECENCY_KEY]: l2RecencyAutoStep.pipe(Effect.provideService(GitLog, gitLog)),
      })
    }),
  ).pipe(Layer.provide(gitLogLayer))
  const runnerLayer = InMemoryWorkflowRunner.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(workflowStoreLayer),
    Layer.provide(sandboxLayer),
    Layer.provide(registryLayer),
    Layer.provide(InMemoryFitnessLedger.layer),
  )
  return Layer.mergeAll(eventStoreLayer, workflowStoreLayer, runnerLayer, sandboxLayer, gitLogLayer)
}

describe('L2 Cycle-Hunt workflow — end-to-end via host-step registry', () => {
  it.effect('fresh hunt (5 days ago) → AUTO step succeeds, WorkflowStepCompleted emitted', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(NOW))
      const runner = yield* WorkflowRunner
      yield* runner
        .run(makeL2CycleHuntWorkflow(), 'l2-run-fresh')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowRunStarted)
      expect(kinds).toContain(EventKind.WorkflowStepCompleted)
    }).pipe(Effect.provide(makeLayer([huntCommit(5)]))),
  )

  it.effect('stale hunt (20 days ago) → AUTO step fails (guard fires)', () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(NOW))
      const runner = yield* WorkflowRunner
      const run = yield* runner
        .run(makeL2CycleHuntWorkflow(), 'l2-run-stale')
        .pipe(Effect.provideService(CurrentCorrelationId, makeCorrelationId('test-corr')))
      // Runner now returns a failed WorkflowRun instead of dying.
      expect(run.status).toBe('failed')
      const store = yield* EventStore
      const events = yield* store.query({}).pipe(Effect.orDie)
      const kinds = events.map(e => e.kind)
      expect(kinds).toContain(EventKind.WorkflowStepFailed)
      expect(kinds).toContain(EventKind.WorkflowRunFailed)
    }).pipe(Effect.provide(makeLayer([huntCommit(20)]))),
  )
})
