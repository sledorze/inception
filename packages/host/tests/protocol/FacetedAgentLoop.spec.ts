/**
 * Protocol contract test for the FacetedAgentLoop driven port.
 *
 * Adapters under test:
 *   - Default (Context.Reference noop) — dies if called; confirms the interface shape.
 *   - FacetedAgentLoopLive — the production adapter; runs an attenuated agent loop.
 *
 * Contract:
 *   - `run({actor, briefRef, tools, prompt, correlationId})` returns Effect<string>.
 *   - Tools not in `tools` list are denied by the per-step PolicyGate.
 *   - Full behavioral coverage is in tests/integration/workflowStepFacet.integration.test.ts.
 */
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { Effect, Exit, Layer } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { FacetedAgentLoopLive } from '../../src/runtime/facetedAgentLoopLive.ts'
import { FacetedAgentLoop } from '../../src/ports/driven/FacetedAgentLoop.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'
import { makeBriefRef, makeToolName } from '../../src/domain/identifiers.ts'
import type { CorrelationId } from '../../src/domain/ids.ts'

const CORR = 'proto-facet-test' as CorrelationId
const BRIEF_PATH = new URL('../fixtures/facet-analyst-brief.md', import.meta.url).pathname

// ─── default (noop) contract ──────────────────────────────────────────────────

describe('FacetedAgentLoop default (Context.Reference)', () => {
  it.effect('default value dies with a descriptive message when run() is called', () =>
    Effect.gen(function* () {
      const loop = yield* FacetedAgentLoop
      const exit = yield* loop
        .run({ actor: 'alfred', briefRef: makeBriefRef('/dev/null'), correlationId: CORR, prompt: '', tools: [] })
        .pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
    }),
  )
})

// ─── FacetedAgentLoopLive contract ───────────────────────────────────────────

const TEXT_STUB = JSON.stringify({
  choices: [{ finish_reason: 'stop', index: 0, message: { content: 'facet loop ok', role: 'assistant' } }],
  created: 0,
  id: 'proto-stub-r1',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 20, total_tokens: 25 },
})

const TOOLS = [{ description: 'Read-only tool.', inputSchema: { type: 'object' }, name: 'read-traces', roles: [] }]

const llmLayer = makeLlmStubLayer([{ body: TEXT_STUB, status: 200 }])
const {
  storeLayer,
  registryLayer,
  workspaceLayer,
  handleRegLayer,
  policyGateLayer,
  capabilityRegistryLayer,
  contentStoreLayer,
  adminQueryLayer,
  workItemGatewayLayer,
} = makeToolkitComponents(TOOLS, {}, ['read-traces'])

const testLoopLayer = FacetedAgentLoopLive.pipe(
  Layer.provide(storeLayer),
  Layer.provide(registryLayer),
  Layer.provide(workspaceLayer),
  Layer.provide(handleRegLayer),
  Layer.provide(policyGateLayer),
  Layer.provide(capabilityRegistryLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(adminQueryLayer),
  Layer.provide(workItemGatewayLayer),
  Layer.provide(NodeFileSystem.layer),
  Layer.provide(NodeServices.layer),
  Layer.provide(llmLayer),
)

describe('FacetedAgentLoopLive', () => {
  it.effect('run() returns a non-empty string for a text-only LLM response', () =>
    Effect.gen(function* () {
      const loop = yield* FacetedAgentLoop
      const result = yield* loop.run({
        actor: 'alfred',
        briefRef: makeBriefRef(BRIEF_PATH),
        correlationId: CORR,
        prompt: 'analyse',
        tools: [makeToolName('read-traces')],
      })
      expect(typeof result).toBe('string')
      expect(result.length).toBeGreaterThan(0)
    }).pipe(Effect.provide(testLoopLayer)),
  )
})
