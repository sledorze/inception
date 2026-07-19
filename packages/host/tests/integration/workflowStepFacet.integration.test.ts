/**
 * Acceptance test: per-step Facet (Miller-style attenuated capability).
 *
 * Three cases:
 *   1. Positive — facet present, in-facet tool succeeds → PainItemOpened fires.
 *   2. Guard-fire — facet present, off-facet tool denied → no WorkspaceWritten event.
 *   3. Back-compat — no facet → existing generateText + PAIN-block regex path unchanged.
 *
 * Tests `WorkflowJudge.run()` directly (bypasses runStep) to avoid pulling in
 * SandboxExecutor + HostStepRegistry which are not needed for the JUDGEMENT branch.
 */
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { Effect, Exit, Layer } from 'effect'
import { expect, layer } from '@effect/vitest'
import { AgentWorkflowJudge } from '../../src/adapters/driven/AgentWorkflowJudge.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'
import { FacetedAgentLoopLive } from '../../src/runtime/facetedAgentLoopLive.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { WorkflowJudge } from '../../src/domain/workflowJudge.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'
import { brief } from '../../src/domain/brief.ts'
import { OpenPainItemTool } from '../../src/adapters/driving/tools/openPainItem.ts'
import { ListPainItemsTool } from '../../src/adapters/driving/tools/listPainItems.ts'
import { ReadTracesTool } from '../../src/adapters/driving/tools/readTraces.ts'

const CORR = 'facet-test-001' as CorrelationId

const PAIN_BRIEF = brief`Analyse traces and file PAINs using ${OpenPainItemTool} and ${ListPainItemsTool}.`
const READ_ONLY_BRIEF = brief`Analyse traces using ${ReadTracesTool}.`

// ─── Shared tool registry ────────────────────────────────────────────────────

const TOOLS = [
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
    description: 'Returns recent event metadata.',
    inputSchema: { type: 'object' },
    name: 'read-traces',
    roles: [],
  },
  {
    description: 'Writes a file to the workspace.',
    inputSchema: {
      properties: { content: { type: 'string' }, path: { type: 'string' } },
      required: ['path', 'content'],
      type: 'object',
    },
    name: 'write-workspace',
    roles: [],
  },
]

// ─── 1. Positive case: in-facet tool (open-pain-item) fires ─────────────────

const PAIN_TOOL_CALL = JSON.stringify({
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
                body: 'No trace data found. Upstream capture may be stopped.',
                painId: 'P-test-facet-blocked-001',
                severity: 'medium',
                title: '[BLOCKED-FACET] facet step — no trace data',
              }),
              name: 'open-pain-item',
            },
            id: 'call_facet_positive_001',
            type: 'function',
          },
        ],
      },
    },
  ],
  created: 0,
  id: 'stub-facet-r1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 15, prompt_tokens: 60, total_tokens: 75 },
})

const FACET_TEXT_REPLY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: {
        content: 'Filed PAIN P-test-facet-blocked-001 for absent trace data.',
        role: 'assistant',
      },
    },
  ],
  created: 0,
  id: 'stub-facet-r2',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 12, prompt_tokens: 80, total_tokens: 92 },
})

const llmPositive = makeLlmStubLayer([
  { body: PAIN_TOOL_CALL, status: 200 },
  { body: FACET_TEXT_REPLY, status: 200 },
])

const {
  storeLayer: storePos,
  registryLayer: regPos,
  workspaceLayer: wsPos,
  handleRegLayer: hrPos,
  policyGateLayer: pgPos,
  capabilityRegistryLayer: capPos,
  contentStoreLayer: csPos,
  adminQueryLayer: aqPos,
  workItemGatewayLayer: wigPos,
} = makeToolkitComponents(TOOLS, {}, ['open-pain-item', 'list-pain-items', 'read-traces', 'write-workspace'])

const facetedLoopPos = FacetedAgentLoopLive.pipe(
  Layer.provide(storePos),
  Layer.provide(regPos),
  Layer.provide(wsPos),
  Layer.provide(hrPos),
  Layer.provide(pgPos),
  Layer.provide(capPos),
  Layer.provide(csPos),
  Layer.provide(aqPos),
  Layer.provide(wigPos),
  Layer.provide(NodeFileSystem.layer),
  Layer.provide(NodeServices.layer),
  Layer.provide(llmPositive),
)

const judgePos = AgentWorkflowJudge.layer.pipe(
  Layer.provide(llmPositive),
  Layer.provide(storePos),
  Layer.provide(wigPos),
  Layer.provide(facetedLoopPos),
)

const PositiveLayer = Layer.mergeAll(judgePos, storePos, wigPos, NodeFileSystem.layer)

layer(PositiveLayer)('Facet positive — in-facet tool fires', it => {
  it.effect('PainItemOpened when open-pain-item is in the facet', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const store = yield* EventStore

      yield* judge.run({
        actor: 'alfred',
        correlationId: CORR,
        facet: { brief: PAIN_BRIEF },
        prompt: 'analyse available traces and file a PAIN if blocked',
      })

      const painEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(painEvents).toHaveLength(1)
      const payload = painEvents[0]!.payload as Record<string, unknown>
      expect(payload['painId']).toBe('P-test-facet-blocked-001')
      expect(String(payload['title'])).toContain('[BLOCKED-FACET]')
      // Regression guard: tool handlers must see the call-site correlationId, not 'bootstrap'.
      // Effect.provideService(CurrentCorrelationId, correlationId) in callLlm propagates
      // correctly because Effect.context<FacetedLoopCtx>() does not capture services outside R.
      expect(painEvents[0]!.correlationId).toBe(CORR)
    }),
  )
})

// ─── 2. Guard-fire: off-facet tool (write-workspace) denied ─────────────────

const WRITE_WS_TOOL_CALL = JSON.stringify({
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
              arguments: JSON.stringify({ content: 'injected content', path: 'output.md' }),
              name: 'write-workspace',
            },
            id: 'call_facet_guard_001',
            type: 'function',
          },
        ],
      },
    },
  ],
  created: 0,
  id: 'stub-guard-r1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 10, prompt_tokens: 55, total_tokens: 65 },
})

const GUARD_TEXT_REPLY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: {
        content: 'write-workspace was not available.',
        role: 'assistant',
      },
    },
  ],
  created: 0,
  id: 'stub-guard-r2',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 8, prompt_tokens: 75, total_tokens: 83 },
})

const llmGuard = makeLlmStubLayer([
  { body: WRITE_WS_TOOL_CALL, status: 200 },
  { body: GUARD_TEXT_REPLY, status: 200 },
])

const {
  storeLayer: storeGuard,
  registryLayer: regGuard,
  workspaceLayer: wsGuard,
  handleRegLayer: hrGuard,
  policyGateLayer: pgGuard,
  capabilityRegistryLayer: capGuard,
  contentStoreLayer: csGuard,
  adminQueryLayer: aqGuard,
  workItemGatewayLayer: wigGuard,
} = makeToolkitComponents(TOOLS, {}, ['open-pain-item', 'list-pain-items', 'read-traces', 'write-workspace'])

const facetedLoopGuard = FacetedAgentLoopLive.pipe(
  Layer.provide(storeGuard),
  Layer.provide(regGuard),
  Layer.provide(wsGuard),
  Layer.provide(hrGuard),
  Layer.provide(pgGuard),
  Layer.provide(capGuard),
  Layer.provide(csGuard),
  Layer.provide(aqGuard),
  Layer.provide(wigGuard),
  Layer.provide(NodeFileSystem.layer),
  Layer.provide(NodeServices.layer),
  Layer.provide(llmGuard),
)

const judgeGuard = AgentWorkflowJudge.layer.pipe(
  Layer.provide(llmGuard),
  Layer.provide(storeGuard),
  Layer.provide(wigGuard),
  Layer.provide(facetedLoopGuard),
)

const GuardLayer = Layer.mergeAll(judgeGuard, storeGuard, wigGuard, NodeFileSystem.layer)

layer(GuardLayer)('Facet guard-fire — off-facet tool denied', it => {
  it.effect('no WorkspaceWritten event when write-workspace is not in the facet', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const store = yield* EventStore

      // write-workspace is NOT in the brief's subset toolkit. The Effect/AI framework
      // validates the tool call name against the registered schemas → InvalidOutputError.
      // generateWithRecovery recovers from InvalidOutputError (tells the LLM to use valid
      // tools) — the loop succeeds but write-workspace is never executed.
      // The tool schema is never sent to the LLM: security property is the absence of the
      // WorkspaceWritten event, not a loop failure.
      const exit = yield* judge
        .run({
          actor: 'alfred',
          correlationId: CORR,
          facet: { brief: READ_ONLY_BRIEF },
          prompt: 'write summary to output.md',
        })
        .pipe(Effect.exit)
      expect(Exit.isSuccess(exit)).toBe(true)

      const wsEvents = yield* store.query({ kind: ['WorkspaceWritten'] as const }).pipe(Effect.orDie)
      expect(wsEvents).toHaveLength(0)
    }),
  )
})

// ─── 3. Back-compat: no facet → existing generateText path unchanged ─────────

const BACK_COMPAT_VERDICT =
  'Evidence shows a friction point.\n' +
  'PAIN:P-test-backcompat-001|low|Back-compat PAIN\n' +
  'Detected by the legacy regex path in test.'

const BACK_COMPAT_LLM = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: { content: BACK_COMPAT_VERDICT, role: 'assistant' },
    },
  ],
  created: 0,
  id: 'stub-backcompat-r1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 20, prompt_tokens: 50, total_tokens: 70 },
})

const llmBackCompat = makeLlmStubLayer([{ body: BACK_COMPAT_LLM, status: 200 }])

const { storeLayer: storeBc, workItemGatewayLayer: wigBc } = makeToolkitComponents(TOOLS, {})

const judgeBc = AgentWorkflowJudge.layer.pipe(
  Layer.provide(llmBackCompat),
  Layer.provide(storeBc),
  Layer.provide(wigBc),
)

const BackCompatLayer = Layer.mergeAll(judgeBc, storeBc, wigBc)

layer(BackCompatLayer)('Facet back-compat — no facet uses existing generateText path', it => {
  it.effect('PainItemOpened via PAIN-block regex when no facet is provided', () =>
    Effect.gen(function* () {
      const judge = yield* WorkflowJudge
      const store = yield* EventStore

      // No facet — triggers legacy generateText + regex path.
      yield* judge.run({ actor: 'claude', correlationId: CORR, prompt: 'judge this workflow' })

      const painEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
      expect(painEvents).toHaveLength(1)
      expect((painEvents[0]!.payload as Record<string, unknown>)['painId']).toBe('P-test-backcompat-001')
    }),
  )
})
