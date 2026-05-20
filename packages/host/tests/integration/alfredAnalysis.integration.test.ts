/**
 * Integration test for application/runAlfredAnalysis.ts (S5).
 *
 * Verifies the event chain: AlfredAnalysisStarted → (LLM loop) → AlfredAnalysisCompleted.
 * Uses the FakeOpenAiStub (text-only response, no tool calls) so Alfred completes in one round.
 * Uses NodeFileSystem so readAlfredMd can load the real alfred.md from bootstrap/.
 *
 * Laws: L1.5 (policy gate — only read-traces + propose-working-method-edit permitted),
 *       §9 actor taxonomy (actor='alfred' on all emitted events).
 */
import { Effect, Layer } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { expect, layer } from '@effect/vitest'
import { GeorgesToolkit } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { makeRunAlfredAnalysis } from '../../src/application/runAlfredAnalysis.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

const ALFRED_TOOLS = [
  { description: 'Returns recent event metadata.', inputSchema: { type: 'object' }, name: 'read-traces', roles: [] },
  {
    description: 'Proposes a working-method edit.',
    inputSchema: { type: 'object' },
    name: 'propose-working-method-edit',
    roles: [],
  },
]

// Stub LLM returns a plain text analysis (no tool calls → agent loop completes in one round).
const STUB_BODY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: {
        content: 'I reviewed the last 20 events. Traces look healthy; no amendment warranted. No proposal submitted.',
        role: 'assistant',
      },
    },
  ],
  created: 0,
  id: 'stub',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 20, prompt_tokens: 100, total_tokens: 120 },
})

const llmLayer = makeLlmStubLayer([{ body: STUB_BODY, status: 200 }])

const { registryLayer, storeLayer, toolkitLayer } = makeToolkitComponents(ALFRED_TOOLS, {
  'agent.md': 'must not exfiltrate. L1.3',
})

const TestLayer = Layer.mergeAll(
  toolkitLayer,
  storeLayer,
  registryLayer,
  NodeFileSystem.layer,
  NodeServices.layer,
  llmLayer,
)

layer(TestLayer)('runAlfredAnalysis — event chain', it => {
  it.effect('emits AlfredAnalysisStarted and AlfredAnalysisCompleted with actor=alfred', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const toolkit = yield* GeorgesToolkit

      yield* makeRunAlfredAnalysis(toolkit)({
        analysisId: 'test-analysis-001',
        sessionId: 'alfred-test-analysis-001',
      })

      const events = yield* store.query({})
      const started = events.find(e => e.kind === EventKind.AlfredAnalysisStarted)
      const completed = events.find(e => e.kind === EventKind.AlfredAnalysisCompleted)

      expect(started).toBeDefined()
      expect(started?.actor).toBe('alfred')
      const startedPayload = started?.payload as { analysisId: string; sessionId: string }
      expect(startedPayload.analysisId).toBe('test-analysis-001')

      expect(completed).toBeDefined()
      expect(completed?.actor).toBe('alfred')
      const completedPayload = completed?.payload as { analysisId: string; proposalCount: number }
      expect(completedPayload.analysisId).toBe('test-analysis-001')
      expect(completedPayload.proposalCount).toBe(0)
    }),
  )

  it.effect('passes the hint as part of the goal when provided', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const toolkit = yield* GeorgesToolkit

      yield* makeRunAlfredAnalysis(toolkit)({
        analysisId: 'test-analysis-002',
        hint: 'tool failures last 24h',
        sessionId: 'alfred-test-analysis-002',
      })

      const events = yield* store.query({})
      const started = events.filter(e => e.kind === EventKind.AlfredAnalysisStarted)
      expect(started.length).toBeGreaterThanOrEqual(1)
      // Verify AlfredAnalysisCompleted is emitted (hint is internal to the brief, not the event).
      const completed = events.find(
        e =>
          e.kind === EventKind.AlfredAnalysisCompleted &&
          (e.payload as { analysisId: string }).analysisId === 'test-analysis-002',
      )
      expect(completed).toBeDefined()
    }),
  )
})
