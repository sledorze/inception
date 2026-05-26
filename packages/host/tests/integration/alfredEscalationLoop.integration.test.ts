/**
 * Acceptance test: Alfred can file a PAIN item when analysis is blocked.
 *
 * Verifies the general ability of reporting: an agent running a loop can
 * call open-pain-item and have the event land in the EventStore.
 *
 * Failure mode confirmed before fix (guard-fire):
 *   ALFRED_PERMITTED_TOOLS excluded 'open-pain-item' → PolicyGate denies the
 *   call → the tool result is a failure payload → no PainItemOpened event.
 *
 * Positive case: permitted list includes 'open-pain-item' → event fires.
 * Negative control: restricted list (without 'open-pain-item') → no event.
 */
import { Effect, Layer } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { expect, layer } from '@effect/vitest'
import { InMemoryPolicyGate } from '../../src/adapters/driven/InMemoryPolicyGate.ts'
import { GeorgesToolkit, GeorgesToolkitLive } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { makeRunAlfredAnalysis } from '../../src/application/runAlfredAnalysis.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

// ─── Alfred tool registry entries ────────────────────────────────────────────

const ALFRED_TOOLS = [
  { description: 'Returns recent event metadata.', inputSchema: { type: 'object' }, name: 'read-traces', roles: [] },
  {
    description: 'Proposes a working-method edit.',
    inputSchema: { type: 'object' },
    name: 'propose-working-method-edit',
    roles: [],
  },
  {
    description: 'Opens a new PAIN item.',
    inputSchema: {
      properties: {
        body: { type: 'string' },
        painId: { type: 'string' },
        severity: { type: 'string' },
        title: { type: 'string' },
      },
      required: ['painId', 'severity', 'title', 'body'],
      type: 'object',
    },
    name: 'open-pain-item',
    roles: [],
  },
  {
    description: 'Lists open PAIN items.',
    inputSchema: { type: 'object' },
    name: 'list-pain-items',
    roles: [],
  },
  {
    description: 'Generates a report.',
    inputSchema: { properties: { content: { type: 'string' }, reportName: { type: 'string' } }, type: 'object' },
    name: 'generate-report',
    roles: [],
  },
]

// ─── stub LLM responses ──────────────────────────────────────────────────────

// Round 1: Alfred calls open-pain-item to report a blocked analysis.
const TOOL_CALL_BODY = JSON.stringify({
  choices: [
    {
      finish_reason: 'tool_calls',
      index: 0,
      message: {
        content: null,
        role: 'assistant',
        tool_calls: [
          {
            function: {
              arguments: JSON.stringify({
                body: 'No trace events found in the EventStore. Upstream session capture may have stopped.',
                painId: 'P-test-alfred-blocked-coach-001',
                severity: 'medium',
                title: '[BLOCKED-COACH] analyse traces — no trace data available',
              }),
              name: 'open-pain-item',
            },
            id: 'call_alfred_blocked_001',
            type: 'function',
          },
        ],
      },
    },
  ],
  created: 0,
  id: 'stub-alfred-round1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 15, prompt_tokens: 60, total_tokens: 75 },
})

// Round 2: Alfred wraps up with a text-only response.
const TEXT_BODY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: {
        content: 'Filed PAIN item P-test-alfred-blocked-coach-001 for absent trace data.',
        role: 'assistant',
      },
    },
  ],
  created: 0,
  id: 'stub-alfred-round2',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 12, prompt_tokens: 80, total_tokens: 92 },
})

// ─── Positive case: permitted tools include open-pain-item ──────────────────

const PERMITTED_WITH_OPEN_PAIN = [
  'open-pain-item',
  'list-pain-items',
  'read-traces',
  'propose-working-method-edit',
  'generate-report',
]

const llmLayer = makeLlmStubLayer([
  { body: TOOL_CALL_BODY, status: 200 },
  { body: TEXT_BODY, status: 200 },
])

const { storeLayer, registryLayer, toolkitLayer } = makeToolkitComponents(ALFRED_TOOLS, {}, PERMITTED_WITH_OPEN_PAIN)

const TestLayer = Layer.mergeAll(toolkitLayer, storeLayer, registryLayer, NodeFileSystem.layer, llmLayer)

layer(TestLayer)('Alfred escalation loop — positive case (open-pain-item permitted)', it => {
  it.effect('PainItemOpened event is filed when Alfred calls open-pain-item', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const store = yield* EventStore

      yield* makeRunAlfredAnalysis(toolkit)({
        analysisId: 'test-alfred-escalation-positive',
        hint: 'no trace data available',
        sessionId: 'alfred-escalation-positive-001',
      })

      const painEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(painEvents).toHaveLength(1)
      const payload = painEvents[0]!.payload as Record<string, unknown>
      expect(payload['painId']).toBe('P-test-alfred-blocked-coach-001')
      expect(String(payload['title'])).toContain('[BLOCKED-COACH]')
    }),
  )
})

// ─── Negative control: guard-fire — restricted toolkit denies open-pain-item ─
// Proves the PolicyGate is what enables the path; without it, no PAIN is filed.

const PERMITTED_WITHOUT_OPEN_PAIN = ['read-traces', 'propose-working-method-edit', 'generate-report']

// Same LLM responses, but restricted policyGate.
// The stub LLM still emits the open-pain-item call — but the PolicyGate denies it.
// The tool handler returns a failure payload; the loop continues to round 2 (text).
// No PainItemOpened event is emitted.
const llmLayerRestricted = makeLlmStubLayer([
  { body: TOOL_CALL_BODY, status: 200 },
  { body: TEXT_BODY, status: 200 },
])

const {
  storeLayer: storeLayerRestricted,
  registryLayer: registryLayerRestricted,
  adminQueryLayer,
  workItemGatewayLayer,
  capabilityRegistryLayer,
  contentStoreLayer,
  handleRegLayer,
  workspaceLayer,
} = makeToolkitComponents(ALFRED_TOOLS, {})

// Rebuild toolkit with restricted PolicyGate (no open-pain-item).
const restrictedPolicyGateLayer = InMemoryPolicyGate.layer(PERMITTED_WITHOUT_OPEN_PAIN)
const restrictedToolkitLayer = GeorgesToolkitLive.pipe(
  Layer.provide(storeLayerRestricted),
  Layer.provide(registryLayerRestricted),
  Layer.provide(workspaceLayer),
  Layer.provide(handleRegLayer),
  Layer.provide(restrictedPolicyGateLayer),
  Layer.provide(capabilityRegistryLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(adminQueryLayer),
  Layer.provide(workItemGatewayLayer),
  Layer.provide(NodeServices.layer),
)

const RestrictedTestLayer = Layer.mergeAll(
  restrictedToolkitLayer,
  storeLayerRestricted,
  registryLayerRestricted,
  NodeFileSystem.layer,
  llmLayerRestricted,
)

layer(RestrictedTestLayer)('Alfred escalation loop — negative control (open-pain-item denied)', it => {
  it.effect('no PainItemOpened event when PolicyGate excludes open-pain-item', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const store = yield* EventStore

      yield* makeRunAlfredAnalysis(toolkit)({
        analysisId: 'test-alfred-escalation-negative',
        hint: 'no trace data available',
        sessionId: 'alfred-escalation-negative-001',
      })

      const painEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(painEvents).toHaveLength(0)
    }),
  )
})
