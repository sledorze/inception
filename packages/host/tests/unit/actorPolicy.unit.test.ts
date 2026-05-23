/**
 * Tests for the actor-kind authority policy (domain/actorPolicy.ts).
 *
 * TDD red→green for the access-isolation feature:
 *  (a) Pure validator: allowlist lookups
 *  (b) PolicyEnforcedEventStore: rejects violations, passes valid pairs
 *  (c) Cross-cutting: every EventKind in the registry has exactly one declared actor
 */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { PolicyEnforcedEventStore } from '../../src/adapters/driven/PolicyEnforcedEventStore.ts'
import { ActorKindViolation, allowedKindsFor, checkActorKind } from '../../src/domain/actorPolicy.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore, EventStoreError } from '../../src/ports/driven/EventStore.ts'
import type { NewEvent } from '../../src/ports/driven/EventStore.ts'
import { FIXED_ISO } from '../helpers/testTime.ts'

const baseEvent = (): NewEvent => ({
  actor: 'user',
  correlationId: randomUUID(),
  kind: EventKind.GoalSubmitted,
  occurredAt: FIXED_ISO,
  payload: {},
  schemaV: 1,
  sessionId: randomUUID(),
  storyRef: 'S1',
  tenantId: 'default',
})

const enforcedLayer = PolicyEnforcedEventStore.layer.pipe(Layer.provide(InMemoryEventStore.layer))

const run = <A>(eff: Effect.Effect<A, unknown, EventStore>) => Effect.provide(eff, enforcedLayer)

// ─── pure validator ───────────────────────────────────────────────────────────

describe('checkActorKind — pure allowlist', () => {
  it('user is allowed to submit goals', () => {
    expect(checkActorKind('user', EventKind.GoalSubmitted)).toBe(true)
  })

  it('host emits workflow events', () => {
    expect(checkActorKind('host', EventKind.WorkflowRunStarted)).toBe(true)
    expect(checkActorKind('host', EventKind.GoalCompleted)).toBe(true)
  })

  it('claude emits PainItemArchived', () => {
    expect(checkActorKind('claude', EventKind.PainItemArchived)).toBe(true)
  })

  it('alfred emits Alfred analysis events', () => {
    expect(checkActorKind('alfred', EventKind.AlfredAnalysisStarted)).toBe(true)
    expect(checkActorKind('alfred', EventKind.AlfredAnalysisCompleted)).toBe(true)
  })

  it('georges is not allowed to emit PainItemArchived — only claude can', () => {
    expect(checkActorKind('georges', EventKind.PainItemArchived)).toBe(false)
  })

  it('user is not allowed to emit GoalCompleted — only host can', () => {
    expect(checkActorKind('user', EventKind.GoalCompleted)).toBe(false)
  })

  it('claude is not allowed to emit GoalSubmitted — only user can', () => {
    expect(checkActorKind('claude', EventKind.GoalSubmitted)).toBe(false)
  })

  it('supervisor emits SupervisorTrip', () => {
    expect(checkActorKind('supervisor', EventKind.SupervisorTrip)).toBe(true)
  })

  it('monitor emits SupervisorDivergence', () => {
    expect(checkActorKind('monitor', EventKind.SupervisorDivergence)).toBe(true)
  })

  it('witness has no allowed kinds yet', () => {
    expect(allowedKindsFor('witness').size).toBe(0)
  })
})

// ─── every EventKind is covered ───────────────────────────────────────────────

describe('coverage', () => {
  it('every EventKind is declared in at least one actor allowlist', () => {
    const allActors = ['user', 'georges', 'host', 'claude', 'alfred', 'supervisor', 'monitor', 'witness'] as const
    const uncovered: string[] = []
    for (const kind of Object.values(EventKind)) {
      const covered = allActors.some(actor => checkActorKind(actor, kind))
      if (!covered) {
        uncovered.push(kind)
      }
    }
    expect(uncovered, `These EventKinds have no declared actor: ${uncovered.join(', ')}`).toHaveLength(0)
  })
})

// ─── PolicyEnforcedEventStore enforcement ────────────────────────────────────

describe('PolicyEnforcedEventStore', () => {
  it.effect('valid actor-kind pair is appended successfully', () =>
    run(
      Effect.gen(function* () {
        const store = yield* EventStore
        const stored = yield* store.append(baseEvent())
        expect(stored.kind).toBe(EventKind.GoalSubmitted)
        expect(stored.actor).toBe('user')
      }),
    ),
  )

  it.effect('georges cannot emit PainItemArchived — actor-kind policy violation', () =>
    run(
      Effect.gen(function* () {
        const store = yield* EventStore
        const err = yield* Effect.flip(
          store.append({ ...baseEvent(), actor: 'georges', kind: EventKind.PainItemArchived }),
        )
        expect(err).toBeInstanceOf(EventStoreError)
        expect((err as EventStoreError).cause).toBeInstanceOf(ActorKindViolation)
        const violation = (err as EventStoreError).cause as ActorKindViolation
        expect(violation.actor).toBe('georges')
        expect(violation.kind).toBe(EventKind.PainItemArchived)
      }),
    ),
  )

  it.effect('user cannot emit GoalCompleted — only host may', () =>
    run(
      Effect.gen(function* () {
        const store = yield* EventStore
        const err = yield* Effect.flip(store.append({ ...baseEvent(), actor: 'user', kind: EventKind.GoalCompleted }))
        expect(err).toBeInstanceOf(EventStoreError)
        expect((err as EventStoreError).cause).toBeInstanceOf(ActorKindViolation)
      }),
    ),
  )

  it.effect('host can emit GoalCompleted', () =>
    run(
      Effect.gen(function* () {
        const store = yield* EventStore
        const stored = yield* store.append({ ...baseEvent(), actor: 'host', kind: EventKind.GoalCompleted })
        expect(stored.kind).toBe(EventKind.GoalCompleted)
      }),
    ),
  )

  it.effect('claude can emit PainItemArchived', () =>
    run(
      Effect.gen(function* () {
        const store = yield* EventStore
        const stored = yield* store.append({ ...baseEvent(), actor: 'claude', kind: EventKind.PainItemArchived })
        expect(stored.kind).toBe(EventKind.PainItemArchived)
      }),
    ),
  )
})
