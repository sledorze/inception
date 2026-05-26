/**
 * Acceptance test for P-workflow-run-discoverability.
 *
 * Verifies AdminQuery.listWorkflowRuns() folds WorkflowRun* events into a
 * queryable index:
 *   1. Empty before any run.
 *   2. WorkflowRunStarted → entry with status 'running'.
 *   3. WorkflowRunCompleted → status 'completed' + durationMs.
 *   4. WorkflowRunFailed → status 'failed' + error.
 *   5. Multiple runs for the same workflowId are all returned.
 */
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { EventStoreAdminQuery } from '../../src/adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { AdminQuery } from '../../src/ports/driving/AdminQuery.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')
const CORR = 'workflow-runs-test' as CorrelationId

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const contentStoreLayer = InMemoryContentStore.layer
  const workItemGatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(contentStoreLayer),
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(NodePath.layer),
  )
  const adminQueryLayer = EventStoreAdminQuery.layer.pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(contentStoreLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workItemGatewayLayer, adminQueryLayer)
}

// Helper: emit raw events into EventStore to simulate workflow runner output.
const appendEvent = (kind: string, payload: unknown, correlationId = CORR) =>
  Effect.gen(function* () {
    const store = yield* EventStore
    yield* store.append({ correlationId, kind, payload }).pipe(Effect.orDie)
  })

describe('WorkflowRun index (P-workflow-run-discoverability)', () => {
  it.effect('listWorkflowRuns returns empty before any run', () =>
    Effect.gen(function* () {
      const query = yield* AdminQuery
      const runs = yield* query.listWorkflowRuns().pipe(Effect.orDie)
      expect(runs).toHaveLength(0)
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('WorkflowRunStarted → entry with status "running"', () =>
    Effect.gen(function* () {
      yield* appendEvent(EventKind.WorkflowRunStarted, {
        runId: 'run-1',
        version: 1,
        workflowId: 'l1-friction-fix',
      })
      const query = yield* AdminQuery
      const runs = yield* query.listWorkflowRuns().pipe(Effect.orDie)
      expect(runs).toHaveLength(1)
      expect(runs[0]).toMatchObject({
        runId: 'run-1',
        status: 'running',
        workflowId: 'l1-friction-fix',
      })
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('WorkflowRunCompleted → status "completed" with durationMs', () =>
    Effect.gen(function* () {
      yield* appendEvent(EventKind.WorkflowRunStarted, {
        runId: 'run-2',
        version: 1,
        workflowId: 'l4-supervisor-monitor',
      })
      yield* appendEvent(EventKind.WorkflowRunCompleted, {
        durationMs: 1234,
        runId: 'run-2',
        stepCount: 3,
        workflowId: 'l4-supervisor-monitor',
      })
      const query = yield* AdminQuery
      const runs = yield* query.listWorkflowRuns().pipe(Effect.orDie)
      expect(runs).toHaveLength(1)
      expect(runs[0]).toMatchObject({
        durationMs: 1234,
        runId: 'run-2',
        status: 'completed',
      })
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('WorkflowRunFailed → status "failed" with error', () =>
    Effect.gen(function* () {
      yield* appendEvent(EventKind.WorkflowRunStarted, {
        runId: 'run-3',
        version: 1,
        workflowId: 'l2-cycle-hunt',
      })
      yield* appendEvent(EventKind.WorkflowRunFailed, {
        durationMs: 500,
        error: 'step timed out',
        runId: 'run-3',
        workflowId: 'l2-cycle-hunt',
      })
      const query = yield* AdminQuery
      const runs = yield* query.listWorkflowRuns().pipe(Effect.orDie)
      expect(runs).toHaveLength(1)
      expect(runs[0]).toMatchObject({
        error: 'step timed out',
        runId: 'run-3',
        status: 'failed',
      })
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('multiple runs for same workflowId are all returned', () =>
    Effect.gen(function* () {
      yield* appendEvent(EventKind.WorkflowRunStarted, {
        runId: 'run-a',
        version: 1,
        workflowId: 'l1-friction-fix',
      })
      yield* appendEvent(EventKind.WorkflowRunStarted, {
        runId: 'run-b',
        version: 1,
        workflowId: 'l1-friction-fix',
      })
      const query = yield* AdminQuery
      const runs = yield* query.listWorkflowRuns().pipe(Effect.orDie)
      expect(runs).toHaveLength(2)
      expect(runs.map(r => r.runId).sort()).toEqual(['run-a', 'run-b'])
    }).pipe(Effect.provide(makeLayer())),
  )
})
