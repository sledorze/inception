/**
 * Adversarial tests for the FacetedAgentLoop + AgentWorkflowJudge facet path.
 *
 * Each test is RED on current code — it documents a concrete failure mode rather
 * than verifying working behaviour.  All three map to findings from the 2026-05-27
 * adversarial review:
 *
 *   B. Session brief instructs LLM to call `list-tools` — never in the faceted
 *      toolkit.  Real LLMs follow the instruction → InvalidOutputError → orDie
 *      → unrecoverable defect.  Test: run with a `list-tools` stub and assert
 *      the exit is NOT a Die (typed failure or success expected).
 *
 *   C. Evidence pipeline bypassed.  AgentWorkflowJudge loads WorkflowClueSurfaced
 *      events for the non-facet path but passes only the bare prompt for the facet
 *      path.  The LLM never sees the run's clue data.  Test: seed a distinctive
 *      clue, run with facet, assert the LLM prompt contained the clue ID.
 *
 * (Finding A — correlationId 'bootstrap' — is tested in workflowStepFacet.integration.test.ts.)
 */
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { Cause, Clock, Effect, Exit, Layer, Ref } from 'effect'
// Cause.isDieReason — narrowing predicate for Effect v4's Reason<E> discriminated union.
import { describe, expect, it, layer } from '@effect/vitest'
import { AgentWorkflowJudge } from '../../src/adapters/driven/AgentWorkflowJudge.ts'
import { FacetedAgentLoopLive } from '../../src/runtime/facetedAgentLoopLive.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { FacetedAgentLoop } from '../../src/ports/driven/FacetedAgentLoop.ts'
import { WorkflowJudge } from '../../src/domain/workflowJudge.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'
import type { SessionId } from '../../src/domain/ids.ts'
import { brief } from '../../src/domain/brief.ts'
import { OpenPainItemTool } from '../../src/adapters/driving/tools/openPainItem.ts'
import { ReadTracesTool } from '../../src/adapters/driving/tools/readTraces.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeCapturingLlmStubLayer, makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

const CORR = 'adversarial-test-001' as CorrelationId

const READ_ONLY_BRIEF = brief`Analyse recent traces using ${ReadTracesTool}.`
const PAIN_BRIEF = brief`Analyse traces and file PAINs using ${OpenPainItemTool}.`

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
    description: 'Returns recent event metadata.',
    inputSchema: { type: 'object' },
    name: 'read-traces',
    roles: [],
  },
]

// ─── B. list-tools instruction causes defect ─────────────────────────────────
//
// buildInitialMessages always emits "Start by calling list-tools..." in the
// session brief.  list-tools is never in the faceted toolkit.  A real LLM
// follows the instruction → InvalidOutputError → orDie → unrecoverable defect.

const LIST_TOOLS_CALL = JSON.stringify({
  choices: [
    {
      finish_reason: 'tool_calls',
      index: 0,
      message: {
        content: null,
        role: 'assistant',
        tool_calls: [
          {
            function: { arguments: '{}', name: 'list-tools' },
            id: 'call_list_tools_001',
            type: 'function',
          },
        ],
      },
    },
  ],
  created: 0,
  id: 'stub-adv-b1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 40, total_tokens: 45 },
})

const TEXT_RECOVERY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: { content: 'No tools available to list.', role: 'assistant' },
    },
  ],
  created: 0,
  id: 'stub-adv-b2',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 8, prompt_tokens: 50, total_tokens: 58 },
})

const llmListTools = makeLlmStubLayer([
  { body: LIST_TOOLS_CALL, status: 200 },
  { body: TEXT_RECOVERY, status: 200 },
])

const {
  storeLayer: storeB,
  registryLayer: regB,
  workspaceLayer: wsB,
  handleRegLayer: hrB,
  policyGateLayer: pgB,
  capabilityRegistryLayer: capB,
  contentStoreLayer: csB,
  adminQueryLayer: aqB,
  workItemGatewayLayer: wigB,
} = makeToolkitComponents(TOOLS, {}, ['read-traces'])

const loopBLayer = FacetedAgentLoopLive.pipe(
  Layer.provide(storeB),
  Layer.provide(regB),
  Layer.provide(wsB),
  Layer.provide(hrB),
  Layer.provide(pgB),
  Layer.provide(capB),
  Layer.provide(csB),
  Layer.provide(aqB),
  Layer.provide(wigB),
  Layer.provide(NodeFileSystem.layer),
  Layer.provide(NodeServices.layer),
  Layer.provide(llmListTools),
)

layer(loopBLayer)(
  'B — list-tools instruction: faceted loop must not defect when LLM calls an out-of-toolkit tool',
  it => {
    it.effect(
      'Exit is NOT a Die — the loop should handle the unknown tool gracefully (currently defects via orDie)',
      () =>
        Effect.gen(function* () {
          const loop = yield* FacetedAgentLoop
          const exit = yield* loop
            .run({ actor: 'alfred', brief: READ_ONLY_BRIEF, correlationId: CORR, prompt: 'analyse' })
            .pipe(Effect.exit)
          // Currently FAILS: exit is a Die because
          // list-tools → InvalidOutputError → generateWithRecovery re-throws → orDie → Die.
          // After fix: loop should either succeed (recover) or produce a typed failure (not Die).
          const isDefect = Exit.isFailure(exit) && exit.cause.reasons.some(Cause.isDieReason)
          expect(isDefect).toBe(false)
        }),
    )
  },
)

// ─── C. Evidence pipeline bypassed ───────────────────────────────────────────
//
// AgentWorkflowJudge (non-facet path) loads WorkflowClueSurfaced events for
// the run's correlationId and injects them as context.  The facet path passes
// only the bare prompt — clue events are silently ignored.  The LLM never
// sees the run's evidence.

const TEXT_ONLY = JSON.stringify({
  choices: [
    {
      finish_reason: 'stop',
      index: 0,
      message: { content: 'Analysis complete.', role: 'assistant' },
    },
  ],
  created: 0,
  id: 'stub-adv-c1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 30, total_tokens: 35 },
})

const {
  storeLayer: storeC,
  registryLayer: regC,
  workspaceLayer: wsC,
  handleRegLayer: hrC,
  policyGateLayer: pgC,
  capabilityRegistryLayer: capC,
  contentStoreLayer: csC,
  adminQueryLayer: aqC,
  workItemGatewayLayer: wigC,
} = makeToolkitComponents(TOOLS, {}, ['read-traces', 'open-pain-item'])

describe('C — evidence pipeline: clue events must reach the LLM prompt in the faceted path', () => {
  it.effect(
    'captured LLM request body contains the distinctive clue ID (currently missing — facet path skips evidence)',
    () =>
      Effect.gen(function* () {
        const capturedRef = yield* Ref.make<readonly string[]>([])
        const capturingLlm = makeCapturingLlmStubLayer([{ body: TEXT_ONLY, status: 200 }], capturedRef)

        const facetedLoopC = FacetedAgentLoopLive.pipe(
          Layer.provide(storeC),
          Layer.provide(regC),
          Layer.provide(wsC),
          Layer.provide(hrC),
          Layer.provide(pgC),
          Layer.provide(capC),
          Layer.provide(csC),
          Layer.provide(aqC),
          Layer.provide(wigC),
          Layer.provide(NodeFileSystem.layer),
          Layer.provide(NodeServices.layer),
          Layer.provide(capturingLlm),
        )

        const judgeC = AgentWorkflowJudge.layer.pipe(
          Layer.provide(capturingLlm),
          Layer.provide(storeC),
          Layer.provide(wigC),
          Layer.provide(facetedLoopC),
        )

        const now = yield* Clock.currentTimeMillis

        yield* Effect.gen(function* () {
          const store = yield* EventStore
          // Seed a WorkflowClueSurfaced event with a recognisable marker.
          yield* store
            .append({
              actor: 'alfred',
              correlationId: CORR,
              kind: EventKind.WorkflowClueSurfaced,
              occurredAt: new Date(now).toISOString(),
              payload: {
                clueId: 'DISTINCTIVE-CLUE-XYZ-ADVERSARIAL',
                runId: 'test-run',
                snapshot: { evaluatedAt: new Date(now).toISOString(), marker: 'adversarial-test' },
                stepId: 'hunt-step',
                workflowId: 'test-wf',
              },
              schemaV: 1,
              sessionId: 'adv-session' as SessionId,
              storyRef: 'S17',
              tenantId: 'default',
            })
            .pipe(Effect.orDie)

          const judge = yield* WorkflowJudge
          // Run with facet — the judge should inject the above clue event into the LLM prompt.
          yield* judge
            .run({
              actor: 'alfred',
              correlationId: CORR,
              facet: { brief: READ_ONLY_BRIEF },
              prompt: 'judge available evidence',
            })
            .pipe(Effect.exit)
          // We don't care if the judge succeeds or fails — we only care what the LLM saw.
        }).pipe(Effect.provide(Layer.mergeAll(judgeC, storeC, wigC, NodeFileSystem.layer)))

        const bodies = yield* Ref.get(capturedRef)
        expect(bodies.length).toBeGreaterThan(0)
        // Currently FAILS: the facet path bypasses the evidence pipeline, so the clue ID
        // never appears in the LLM request body.
        // After fix: AgentWorkflowJudge injects clue events for both facet and non-facet paths.
        expect(bodies[0]).toContain('DISTINCTIVE-CLUE-XYZ-ADVERSARIAL')
      }),
  )
})
