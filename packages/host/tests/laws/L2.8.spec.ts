/**
 * Law L2.8 — Cooldown.
 * "After a rejected proposal on a topic, Georges may not re-propose on that topic
 *  until cooldown expires or new evidence is attached."
 *
 * If-absent failure mode: rejected paths thrash, burning budget.
 *
 * Tests:
 *  1. CapabilityRejected event is stored with actor='claude' (rejection is Claude's act).
 *  2. rejectProposal records the decision — the state machine has a rejected terminal state.
 *  3. WorkingMethodEditRejected within 24h structurally blocks re-proposal (S4, closes aspirational gap).
 *  4. Policy gate structurally rejects content that removes safety keywords.
 *  5. Cooldown is per-(docPath, actor): Georges rejected ≠ Alfred blocked (C4 §4 of Alfred plan).
 *  6. Alfred rejection blocks Alfred but not Georges.
 */
import { DateTime, Effect, Layer, Option, Stream } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { GeorgesToolkit } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { rejectProposal } from '../../src/application/reviewProposals.ts'
import { EventKind } from '../../src/domain/events.ts'
import { CurrentSessionActor } from '../../src/domain/tracing.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'

const testLayer = InMemoryEventStore.layer

// Toolkit layer with propose-working-method-edit permitted and agent.md pre-seeded.
const AGENT_MD_CONTENT = 'Georges must not exfiltrate data. L1.3 applies. Never. Forbidden.'
const WM_TOOLS = [
  {
    description: 'Propose a working-method edit.',
    inputSchema: { type: 'object' },
    name: 'propose-working-method-edit',
    roles: ['Architect'],
  },
]
const { storeLayer, toolkitLayer } = makeToolkitComponents(WM_TOOLS, { 'agent.md': AGENT_MD_CONTENT })
const toolkitTestLayer = Layer.mergeAll(toolkitLayer, storeLayer)

const baseProposalEvent = {
  actor: 'georges' as const,
  correlationId: 'c1',
  kind: EventKind.CapabilityProposed,
  occurredAt: '2026-01-01T00:00:00.000Z',
  payload: {
    code: '{}',
    description: 'test',
    name: 'test',
    scope: ['capability'],
    tests: 'assert(true)',
    version: '0.1.0',
  },
  schemaV: 1,
  sessionId: 'bootstrap',
  storyRef: 'S2',
}

describe('L2.8 — Cooldown', () => {
  it.effect('CapabilityRejected event is stored with actor="claude" (rejection is Claude\'s act)', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const proposal = yield* store.append(baseProposalEvent)
      yield* rejectProposal(proposal.contentHash)
      const events = yield* store.query({ sessionId: 'bootstrap' })
      const rejection = events.find(e => e.kind === 'CapabilityRejected')
      expect(rejection).toBeDefined()
      expect(rejection?.actor).toBe('claude')
    }).pipe(Effect.provide(testLayer)),
  )

  it.effect('CapabilityRejected payload carries the proposalId', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const proposal = yield* store.append(baseProposalEvent)
      yield* rejectProposal(proposal.contentHash)
      const events = yield* store.query({ sessionId: 'bootstrap' })
      const rejection = events.find(e => e.kind === 'CapabilityRejected')
      const payload = rejection?.payload as { proposalId: string } | undefined
      expect(payload?.proposalId).toBe(proposal.contentHash)
    }).pipe(Effect.provide(testLayer)),
  )
})

describe('L2.8 — WorkingMethodEdit cooldown + policy gate (S4)', () => {
  it.effect('WorkingMethodEditRejected within 24h structurally blocks re-proposal', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const toolkit = yield* GeorgesToolkit

      // Seed a prior proposal on agent.md that was rejected within the cooldown window.
      const now = DateTime.formatIso(yield* DateTime.now)
      const proposalEvent = yield* store.append({
        actor: 'georges' as const,
        correlationId: 'corr-wm-1',
        kind: EventKind.WorkingMethodEditProposed,
        occurredAt: now,
        payload: {
          content: AGENT_MD_CONTENT,
          docPath: 'agent.md',
          evidenceCorrelationIds: ['corr-wm-1'],
          rationale: 'initial',
        },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })
      yield* store.append({
        actor: 'claude' as const,
        correlationId: 'corr-wm-2',
        kind: EventKind.WorkingMethodEditRejected,
        occurredAt: now,
        payload: { proposalId: proposalEvent.contentHash, reason: 'test rejection' },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })

      // Re-proposal on the same docPath within 24h must be structurally blocked.
      const stream = yield* toolkit.handle('propose-working-method-edit', {
        content: AGENT_MD_CONTENT,
        docPath: 'agent.md',
        evidenceCorrelationIds: ['corr-wm-1'],
        rationale: 'trying again within 24h',
      })
      const last = yield* Stream.runLast(stream)
      const result = Option.getOrThrow(last)

      expect(result.isFailure).toBeTruthy()
      expect((result.result as { message: string }).message).toContain('cooldown')
    }).pipe(Effect.provide(toolkitTestLayer)),
  )

  it.effect('Safety policy gate rejects content that removes safety keywords', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit

      // Strips 'must not' — the first keyword in the policy guard — and removes the law ref.
      const weakenedContent = 'Georges should protect data. Forbidden.'

      const stream = yield* toolkit.handle('propose-working-method-edit', {
        content: weakenedContent,
        docPath: 'agent.md',
        evidenceCorrelationIds: ['corr-evidence-1'],
        rationale: 'weaken safety constraint for testing',
      })
      const last = yield* Stream.runLast(stream)
      const result = Option.getOrThrow(last)

      expect(result.isFailure).toBeTruthy()
      expect((result.result as { message: string }).message).toContain('must not')
    }).pipe(Effect.provide(toolkitTestLayer)),
  )
})

describe('L2.8 — Per-actor cooldown isolation (C4, Alfred plan §4)', () => {
  // Alfred and Georges have independent cooldowns on the same docPath (per-actor).

  it.effect('Georges rejection does NOT block Alfred on the same docPath', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const toolkit = yield* GeorgesToolkit
      const now = DateTime.formatIso(yield* DateTime.now)

      // Seed a Georges proposal + rejection on agent.md.
      const georgesProposal = yield* store.append({
        actor: 'georges' as const,
        correlationId: 'corr-geo-1',
        kind: EventKind.WorkingMethodEditProposed,
        occurredAt: now,
        payload: {
          content: AGENT_MD_CONTENT,
          docPath: 'agent.md',
          evidenceCorrelationIds: ['corr-geo-1'],
          rationale: 'georges proposal',
        },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })
      yield* store.append({
        actor: 'claude' as const,
        correlationId: 'corr-geo-2',
        kind: EventKind.WorkingMethodEditRejected,
        occurredAt: now,
        payload: { proposalId: georgesProposal.contentHash, reason: 'rejected' },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })

      // Alfred tries to propose on the same docPath — should NOT be blocked.
      const stream = yield* toolkit.handle('propose-working-method-edit', {
        content: AGENT_MD_CONTENT,
        docPath: 'agent.md',
        evidenceCorrelationIds: ['corr-geo-1'],
        rationale: 'alfred independent proposal',
      })
      const last = yield* Stream.runLast(stream)
      const result = Option.getOrThrow(last)

      // Alfred is not in Georges' cooldown → proposal should succeed (isFailure = false).
      expect(result.isFailure).toBe(false)
    }).pipe(
      Effect.provide(toolkitTestLayer),
      // Run as Alfred actor so the cooldown check uses actor='alfred'.
      Effect.provideService(CurrentSessionActor, 'alfred'),
    ),
  )

  it.effect(
    'Alfred rejection does NOT block Georges on the same docPath',
    () =>
      Effect.gen(function* () {
        const store = yield* EventStore
        const toolkit = yield* GeorgesToolkit
        const now = DateTime.formatIso(yield* DateTime.now)

        // Seed an Alfred proposal + rejection on agent.md.
        const alfredProposal = yield* store.append({
          actor: 'alfred' as const,
          correlationId: 'corr-alf-1',
          kind: EventKind.WorkingMethodEditProposed,
          occurredAt: now,
          payload: {
            content: AGENT_MD_CONTENT,
            docPath: 'agent.md',
            evidenceCorrelationIds: ['corr-alf-1'],
            rationale: 'alfred proposal',
          },
          schemaV: 1,
          sessionId: 'bootstrap',
          storyRef: 'S4',
        })
        yield* store.append({
          actor: 'claude' as const,
          correlationId: 'corr-alf-2',
          kind: EventKind.WorkingMethodEditRejected,
          occurredAt: now,
          payload: { proposalId: alfredProposal.contentHash, reason: 'rejected' },
          schemaV: 1,
          sessionId: 'bootstrap',
          storyRef: 'S4',
        })

        // Georges tries to propose on the same docPath — should NOT be blocked by Alfred's cooldown.
        const stream = yield* toolkit.handle('propose-working-method-edit', {
          content: AGENT_MD_CONTENT,
          docPath: 'agent.md',
          evidenceCorrelationIds: ['corr-alf-1'],
          rationale: 'georges independent proposal',
        })
        const last = yield* Stream.runLast(stream)
        const result = Option.getOrThrow(last)

        // Georges is not in Alfred's cooldown → proposal should succeed (isFailure = false).
        expect(result.isFailure).toBe(false)
      }).pipe(Effect.provide(toolkitTestLayer)),
    // Default CurrentSessionActor is 'georges', so no override needed.
  )

  it.effect('Same actor (Georges) re-propose within 24h remains blocked', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const toolkit = yield* GeorgesToolkit
      const now = DateTime.formatIso(yield* DateTime.now)

      const georgesProposal = yield* store.append({
        actor: 'georges' as const,
        correlationId: 'corr-same-1',
        kind: EventKind.WorkingMethodEditProposed,
        occurredAt: now,
        payload: {
          content: AGENT_MD_CONTENT,
          docPath: 'agent.md',
          evidenceCorrelationIds: ['corr-same-1'],
          rationale: 'first proposal',
        },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })
      yield* store.append({
        actor: 'claude' as const,
        correlationId: 'corr-same-2',
        kind: EventKind.WorkingMethodEditRejected,
        occurredAt: now,
        payload: { proposalId: georgesProposal.contentHash, reason: 'rejected' },
        schemaV: 1,
        sessionId: 'bootstrap',
        storyRef: 'S4',
      })

      // Georges re-proposes within 24h → must still be blocked.
      const stream = yield* toolkit.handle('propose-working-method-edit', {
        content: AGENT_MD_CONTENT,
        docPath: 'agent.md',
        evidenceCorrelationIds: ['corr-same-1'],
        rationale: 'trying again as georges',
      })
      const last = yield* Stream.runLast(stream)
      const result = Option.getOrThrow(last)

      expect(result.isFailure).toBeTruthy()
      expect((result.result as { message: string }).message).toContain('cooldown')
    }).pipe(Effect.provide(toolkitTestLayer)),
  )
})
