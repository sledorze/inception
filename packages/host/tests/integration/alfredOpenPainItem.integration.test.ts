/**
 * Acceptance test for P-alfred-cannot-register-pain.
 *
 * Verifies the full loop:
 *   1. JUDGEMENT step with a "PAIN:..." verdict → PainItemOpened in EventStore.
 *   2. Re-run with same painId → dedup prevents a second PainItemOpened event.
 *   3. Alfred (actor='alfred') is authorised to emit PainItemOpened (actorPolicy).
 *
 * Uses AgentWorkflowJudge with a stub LanguageModel that emits a PAIN block,
 * an InMemoryEventStore, and EventStoreWorkItemGateway for real PAIN persistence.
 */
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect, Layer } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { describe, expect, it } from '@effect/vitest'
import { AgentWorkflowJudge } from '../../src/adapters/driven/AgentWorkflowJudge.ts'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { EventStoreWorkItemGateway } from '../../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowJudge } from '../../src/domain/workflowJudge.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'

const REPO_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')

// Stub LanguageModel that always returns a verdict with a PAIN block.
const PAIN_VERDICT =
  'Evidence shows friction.\n' +
  'PAIN:P-test-auto-filed|medium|Test auto-filed PAIN\n' +
  'Detected from verdict in test.'

const fakeLmLayer = Layer.succeed(
  LanguageModel.LanguageModel,
  LanguageModel.LanguageModel.of({
    generateObject: (() => Effect.die('not used')) as LanguageModel.Service['generateObject'],
    generateText: () =>
      Effect.succeed(new LanguageModel.GenerateTextResponse([{ text: PAIN_VERDICT, type: 'text' }])) as ReturnType<
        LanguageModel.Service['generateText']
      >,
    streamObject: (() => Effect.die('not used')) as LanguageModel.Service['streamObject'],
    streamText: (() => Effect.die('not used')) as LanguageModel.Service['streamText'],
  }),
)

const makeLayer = () => {
  const eventStoreLayer = InMemoryEventStore.layer
  const contentStoreLayer = InMemoryContentStore.layer
  const workItemGatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT).pipe(
    Layer.provide(eventStoreLayer),
    Layer.provide(contentStoreLayer),
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(NodePath.layer),
  )
  const judgeLayer = AgentWorkflowJudge.layer.pipe(
    Layer.provide(fakeLmLayer),
    Layer.provide(eventStoreLayer),
    Layer.provide(workItemGatewayLayer),
  )
  return Layer.mergeAll(eventStoreLayer, workItemGatewayLayer, judgeLayer)
}

const CORR = 'test-corr-001' as CorrelationId

describe('Alfred PAIN registration from JUDGEMENT verdict', () => {
  it.effect('PainItemOpened is emitted when verdict contains a PAIN: block', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const store = yield* EventStore

      yield* judge.run({ actor: 'alfred', correlationId: CORR, prompt: 'judge this' })

      const events = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
      expect((events[0]!.payload as Record<string, unknown>)['painId']).toBe('P-test-auto-filed')
    }).pipe(Effect.provide(makeLayer())),
  )

  it.effect('dedup: second run with same painId does NOT produce another PainItemOpened', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const store = yield* EventStore

      // First run — files the PAIN
      yield* judge.run({ actor: 'alfred', correlationId: CORR, prompt: 'judge this' })
      // Second run — same painId already open, should be skipped
      yield* judge.run({ actor: 'alfred', correlationId: CORR, prompt: 'judge this again' })

      const events = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(events).toHaveLength(1)
    }).pipe(Effect.provide(makeLayer())),
  )
})
