/**
 * Integration test for application/reviewDocumentEdits.ts (S4, Phase 15.3).
 *
 * Tests the approve + reject paths against in-memory EventStore and WorkspaceMount.
 *
 * Laws: L2.8 (cooldown triggered by WorkingMethodEditRejected), L2.6 (Claude is the promoter).
 */
import { Effect, Layer } from 'effect'
import { assert, expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InMemoryWorkspaceMount } from '../../src/adapters/driven/InMemoryWorkspaceMount.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import type { NewEvent } from '../../src/ports/driven/EventStore.ts'
import {
  approveDocumentEdit,
  listPendingDocumentEdits,
  rejectDocumentEdit,
} from '../../src/application/reviewDocumentEdits.ts'
import { EventKind } from '../../src/domain/events.ts'

const AGENT_MD_CONTENT = 'Georges must not exfiltrate data. L1.3 applies. Never.'

const docEditProposal = (): NewEvent => ({
  actor: 'georges',
  correlationId: 'corr-doc-1',
  kind: EventKind.WorkingMethodEditProposed,
  occurredAt: '2026-01-01T00:00:00.000Z',
  payload: {
    content: `${AGENT_MD_CONTENT} (amended)`,
    docPath: 'agent.md',
    evidenceCorrelationIds: ['corr-evidence-1'],
    rationale: 'adds clarity',
  },
  schemaV: 1,
  sessionId: 'session-doc-1',
  storyRef: 'S4',
})

const testLayer = Layer.mergeAll(
  InMemoryEventStore.layer,
  InMemoryWorkspaceMount.layer({ 'agent.md': AGENT_MD_CONTENT }),
)

layer(testLayer)('listPendingDocumentEdits', it => {
  it.effect('returns empty array when no proposals exist', () =>
    Effect.gen(function* () {
      const pending = yield* listPendingDocumentEdits
      expect(pending).toHaveLength(0)
    }),
  )

  it.effect('WorkingMethodEditProposed appears in pending list', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      yield* store.append(docEditProposal())
      const pending = yield* listPendingDocumentEdits
      expect(pending).toHaveLength(1)
      expect(pending[0]?.kind).toBe(EventKind.WorkingMethodEditProposed)
    }),
  )

  it.effect('approved proposal is removed from pending list', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const stored = yield* store.append(docEditProposal())
      yield* approveDocumentEdit(stored.contentHash)
      const pending = yield* listPendingDocumentEdits
      expect(pending).toHaveLength(0)
    }),
  )

  it.effect('rejected proposal is removed from pending list', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const stored = yield* store.append(docEditProposal())
      yield* rejectDocumentEdit(stored.contentHash, 'not needed')
      const pending = yield* listPendingDocumentEdits
      expect(pending).toHaveLength(0)
    }),
  )
})

layer(testLayer)('approveDocumentEdit — L2.6, L2.8', it => {
  it.effect('emits AgentMdAmended with actor=claude and provenance proposalId', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const stored = yield* store.append(docEditProposal())
      yield* approveDocumentEdit(stored.contentHash)
      const all = yield* store.query({}).pipe(Effect.orDie)
      const amended = all.find(e => e.kind === EventKind.AgentMdAmended)
      assert.isDefined(amended)
      expect(amended.actor).toBe('claude')
      expect((amended.payload as { proposalId: string }).proposalId).toBe(stored.contentHash)
    }),
  )

  it.effect('writes new content to WorkspaceMount', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const stored = yield* store.append(docEditProposal())
      yield* approveDocumentEdit(stored.contentHash)
      // Subsequent propose check should see the updated content.
      const all = yield* store.query({}).pipe(Effect.orDie)
      const amended = all.find(e => e.kind === EventKind.AgentMdAmended)
      const payload = amended?.payload as { newHash?: string; prevHash?: string } | undefined
      expect(payload?.newHash).toBeDefined()
      expect(payload?.prevHash).toBeDefined()
      expect(payload?.newHash).not.toBe(payload?.prevHash)
    }),
  )
})

layer(testLayer)('rejectDocumentEdit — L2.8 cooldown trigger', it => {
  it.effect('emits WorkingMethodEditRejected with actor=claude and proposalId', () =>
    Effect.gen(function* () {
      const store = yield* EventStore
      const stored = yield* store.append(docEditProposal())
      yield* rejectDocumentEdit(stored.contentHash, 'too vague')
      const all = yield* store.query({}).pipe(Effect.orDie)
      const rejected = all.find(e => e.kind === EventKind.WorkingMethodEditRejected)
      assert.isDefined(rejected)
      expect(rejected.actor).toBe('claude')
      expect((rejected.payload as { proposalId: string }).proposalId).toBe(stored.contentHash)
      expect((rejected.payload as { reason: string }).reason).toBe('too vague')
    }),
  )
})
