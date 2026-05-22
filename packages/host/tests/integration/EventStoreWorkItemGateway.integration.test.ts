/**
 * Integration tests for EventStoreWorkItemGateway — Phase A of MD-to-DB migration.
 *
 * RED contract: the gateway is the canonical persistence path for PAIN/TODO work items.
 * Its layer composes from EventStore + ContentStore only — no FileSystem, no repoRoot.
 * Every method emits its event and returns; no side-effect file writes to docs/PAIN.md
 * or docs/TODO.md happen. The MD files are obsolete (Phase E will delete them).
 *
 * Today this test fails to compile/run because the layer requires FileSystem and a
 * repoRoot argument. GREEN: drop both.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer, Schema } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import {
  EventKind,
  PainItemArchivedPayload,
  PainItemOpenedPayload,
  TodoItemCompletedPayload,
  TodoItemOpenedPayload,
  TodoItemStartedPayload,
} from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkItemGateway } from '../../src/ports/driving/WorkItemGateway.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')

const eventStoreLayer = InMemoryEventStore.layer
const contentStoreLayer = InMemoryContentStore.layer
const gatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(NodeFileSystem.layer),
)
const layer = Layer.mergeAll(gatewayLayer, eventStoreLayer, contentStoreLayer)

describe('EventStoreWorkItemGateway — DB-only persistence (Phase A)', () => {
  it.effect('openPainItem emits PainItemOpened — no filesystem dependency', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.openPainItem({
        body: '## P99 — Test\n\nbody',
        painId: 'P99',
        severity: 'slows',
        title: 'Test',
      })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      const payload = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(events[0]!.payload).pipe(Effect.orDie)
      expect(payload.painId).toBe('P99')
      expect(payload.title).toBe('Test')
      expect(payload.severity).toBe('P1')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('closePainItem(fixed) rejects null testPath', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const result = yield* gateway
        .closePainItem({
          body: 'closure',
          closureType: 'fixed',
          commitRef: 'abc1234',
          painId: 'P999',
          severity: 'P1',
          testPath: null,
        })
        .pipe(Effect.flip)
      expect(result.reason).toContain('non-null testPath')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('closePainItem(fixed) rejects a testPath that does not exist on disk', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      const result = yield* gateway
        .closePainItem({
          body: 'closure',
          closureType: 'fixed',
          commitRef: 'abc1234',
          painId: 'P999',
          severity: 'P1',
          testPath: 'packages/host/tests/__does_not_exist__.test.ts',
        })
        .pipe(Effect.flip)
      expect(result.reason).toContain('does not exist on disk')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('closePainItem(fixed) accepts an existing testPath', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.closePainItem({
        body: 'closure',
        closureType: 'fixed',
        commitRef: 'abc1234',
        painId: 'P998',
        severity: 'P1',
        testPath: 'packages/host/tests/integration/EventStoreWorkItemGateway.integration.test.ts',
      })
      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.orDie)
      expect(events.some(e => (e.payload as { painId: string }).painId === 'P998')).toBe(true)
    }).pipe(Effect.provide(layer)),
  )

  it.effect('closePainItem emits PainItemArchived — no filesystem dependency', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.closePainItem({
        body: 'closure body',
        closureType: 'closed-not-a-bug',
        commitRef: 'abc1234',
        painId: 'P99',
        severity: 'P2',
        testPath: null,
      })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.PainItemArchived] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      const payload = yield* Schema.decodeUnknownEffect(PainItemArchivedPayload)(events[0]!.payload).pipe(Effect.orDie)
      expect(payload.painId).toBe('P99')
      expect(payload.closureType).toBe('closed-not-a-bug')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('openTodoItem emits TodoItemOpened — no filesystem dependency', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.openTodoItem({
        phase: '99',
        status: 'todo',
        title: 'Test todo',
        todoId: '99.1',
      })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.TodoItemOpened] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      const payload = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(events[0]!.payload).pipe(Effect.orDie)
      expect(payload.todoId).toBe('99.1')
      expect(payload.phase).toBe('99')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('startTodoItem emits TodoItemStarted — no filesystem dependency', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.startTodoItem({ phase: '99', title: 'Test', todoId: '99.1' })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.TodoItemStarted] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      const payload = yield* Schema.decodeUnknownEffect(TodoItemStartedPayload)(events[0]!.payload).pipe(Effect.orDie)
      expect(payload.todoId).toBe('99.1')
    }).pipe(Effect.provide(layer)),
  )

  it.effect('completeTodoItem emits TodoItemCompleted — no filesystem dependency', () =>
    Effect.gen(function* () {
      const gateway = yield* WorkItemGateway
      yield* gateway.completeTodoItem({ commitRef: 'abc1234', phase: '99', title: 'Test', todoId: '99.1' })

      const store = yield* EventStore
      const events = yield* store.query({ kind: [EventKind.TodoItemCompleted] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      const payload = yield* Schema.decodeUnknownEffect(TodoItemCompletedPayload)(events[0]!.payload).pipe(Effect.orDie)
      expect(payload.todoId).toBe('99.1')
      expect(payload.commitRef).toBe('abc1234')
    }).pipe(Effect.provide(layer)),
  )
})
