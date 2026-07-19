/**
 * Acceptance test: Georges can file a PAIN item when a goal is blocked.
 *
 * Verifies the general ability of reporting for the Georges (end-user) agent loop.
 * The stub LLM simulates a blocked goal: first tool-call is open-pain-item, then
 * the loop ends with a text response.
 *
 * Depends on:
 *   - open-pain-item being in BOOTSTRAP_TOOLS (bind.ts) → permitted by PolicyGate.
 *   - open-pain-item being in tools.yaml for enduser role → visible to the agent.
 *   - agent.md escalation rule instructing Georges to use it when blocked.
 */
import { Effect, Layer } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { expect, layer } from '@effect/vitest'
import { GeorgesToolkit } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { makeSubmitGoal } from '../../src/application/submitGoal.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

// ─── tool registry entries ────────────────────────────────────────────────────

const TOOL_ENTRIES = [
  {
    description: 'Lists open PAIN items.',
    inputSchema: { type: 'object' },
    name: 'list-pain-items',
    roles: ['enduser'],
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
    roles: ['enduser'],
  },
]

const PERMITTED_TOOLS = ['open-pain-item', 'list-pain-items', 'list-tools', 'request-clarification']

// ─── stub LLM: round 1 calls open-pain-item, round 2 returns text ─────────────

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
                body:
                  'The requested data handle synthetic-999 is not registered. ' +
                  'An upstream step must register it before this goal can proceed.',
                painId: 'P-test-georges-blocked-001',
                severity: 'medium',
                title: '[BLOCKED] describe synthetic-999 fixture — handle not registered',
              }),
              name: 'open-pain-item',
            },
            id: 'call_georges_blocked_001',
            type: 'function',
          },
        ],
      },
    },
  ],
  created: 0,
  id: 'stub-georges-round1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 18, prompt_tokens: 70, total_tokens: 88 },
})

const TEXT_BODY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: {
        content: 'Filed PAIN P-test-georges-blocked-001: handle synthetic-999 is not registered.',
        role: 'assistant',
      },
    },
  ],
  created: 0,
  id: 'stub-georges-round2',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 14, prompt_tokens: 90, total_tokens: 104 },
})

// ─── test setup ───────────────────────────────────────────────────────────────

const llmLayer = makeLlmStubLayer([
  { body: TOOL_CALL_BODY, status: 200 },
  { body: TEXT_BODY, status: 200 },
])

const { handleRegLayer, registryLayer, storeLayer, toolkitLayer } = makeToolkitComponents(
  TOOL_ENTRIES,
  {},
  PERMITTED_TOOLS,
)

const TestLayer = Layer.mergeAll(
  toolkitLayer,
  storeLayer,
  handleRegLayer,
  registryLayer,
  NodeFileSystem.layer,
  llmLayer,
)

// ─── acceptance test ──────────────────────────────────────────────────────────

layer(TestLayer)('Georges escalation loop — PainItemOpened when goal is blocked', it => {
  it.effect('open-pain-item handler fires and PainItemOpened event lands in EventStore', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const store = yield* EventStore

      yield* makeSubmitGoal(toolkit)({
        goal: 'Describe the synthetic-999 fixture.',
        handleId: 'synthetic-999',
      })

      const painEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(painEvents).toHaveLength(1)
      const payload = painEvents[0]!.payload as Record<string, unknown>
      expect(payload['painId']).toBe('P-test-georges-blocked-001')
      expect(String(payload['title'])).toContain('[BLOCKED]')

      // GoalCompleted still fires — the loop ended normally.
      const completed = yield* store.query({ kind: ['GoalCompleted'] }).pipe(Effect.orDie)
      expect(completed).toHaveLength(1)
    }),
  )
})
