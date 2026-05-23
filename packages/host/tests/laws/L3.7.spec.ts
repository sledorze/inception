/**
 * Law L3.7 — Continuous Risk Supervision.
 * "Each row of the Risk Register (§3.5) is a live signal with a declared threshold,
 *  cadence, and action. A Supervisor computes signals from the event store and
 *  emits trip events. A Monitor independently recomputes a randomly-selected subset;
 *  disagreements trip SupervisorDivergence."
 *
 * If-absent failure mode: risks degrade into a static list, OR the Supervisor
 * becomes a Goodhart target and single point of failure with no out-of-domain check.
 *
 * Tests assert:
 * - R1 trips when HandleExhausted events are present (bootstrap proxy for DP ε-exhaust).
 * - R2 trips when uncorroborated-event ratio exceeds 5 % (bootstrap=true §12).
 * - R5 trips when SandboxEscapeAttempt events are present (threshold > 0, continuous).
 * - SupervisorDivergence event is emitted when Monitor disagrees with Supervisor.
 */
import { randomUUID } from 'node:crypto'
import { Effect, Layer } from 'effect'
import { expect, layer } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { InProcessSupervisor } from '../../src/adapters/driven/InProcessSupervisor.ts'
import { checkBindingDivergence } from '../../src/application/bindingDivergence.ts'
import { checkSupervisorDivergence } from '../../src/application/supervisorDivergence.ts'
import { EventKind } from '../../src/domain/events.ts'
import type { ToolEntry } from '../../src/domain/toolEntry.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import type { NewEvent } from '../../src/ports/driven/EventStore.ts'
import { Supervisor } from '../../src/ports/driven/Supervisor.ts'
import type { SignalResult } from '../../src/ports/driven/Supervisor.ts'
import { FIXED_ISO } from '../helpers/testTime.ts'

const testLayer = InProcessSupervisor.layer.pipe(Layer.provideMerge(InMemoryEventStore.layer))

const makeEvent = (
  sessionId: string,
  actor: NewEvent['actor'],
  correlationId: string,
  kind = 'ToolResult',
): NewEvent => ({
  actor,
  correlationId,
  kind,
  occurredAt: FIXED_ISO,
  payload: {},
  schemaV: 1,
  sessionId,
  storyRef: 'S1',
})

layer(testLayer)('L3.7 — Continuous Risk Supervision', it => {
  it.effect('R1 trips when a HandleExhausted event is present (bootstrap DP proxy)', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      yield* store.append({
        actor: 'host',
        correlationId: randomUUID(),
        kind: EventKind.HandleExhausted,
        occurredAt: FIXED_ISO,
        payload: { bitsConsumed: 80_001, handleId: 'h1' },
        schemaV: 1,
        sessionId,
        storyRef: 'S1',
      })
      const supervisor = yield* Supervisor
      const results = yield* supervisor.evaluate(sessionId)
      const r1 = results.find(r => r.riskId === 'R1')
      expect(r1?.tripped).toBeTruthy()
    }),
  )

  it.effect('R2 trips when uncorroborated-event ratio exceeds 5 % (L3.7, bootstrap=true)', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      const pairedId = randomUUID()
      yield* store.append(makeEvent(sessionId, 'host', pairedId, EventKind.ToolResultObserved))
      yield* store.append(makeEvent(sessionId, 'georges', pairedId, 'ScriptSucceeded'))
      for (let i = 0; i < 19; i++) {
        yield* store.append(makeEvent(sessionId, 'georges', randomUUID(), 'ScriptSucceeded'))
      }
      const supervisor = yield* Supervisor
      const results = yield* supervisor.evaluate(sessionId)
      const r2 = results.find(r => r.riskId === 'R2')
      expect(r2?.tripped).toBeTruthy()
      expect(r2?.currentValue).toBeGreaterThan(0.05)
    }),
  )

  it.effect('R2 does NOT trip when all Georges events are corroborated', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      for (let i = 0; i < 5; i++) {
        const corrId = randomUUID()
        yield* store.append(makeEvent(sessionId, 'host', corrId, 'ToolResultObserved'))
        yield* store.append(makeEvent(sessionId, 'georges', corrId, 'ScriptSucceeded'))
      }
      const supervisor = yield* Supervisor
      const results = yield* supervisor.evaluate(sessionId)
      const r2 = results.find(r => r.riskId === 'R2')
      expect(r2?.tripped).toBeFalsy()
    }),
  )

  it.effect('R5 trips when a SandboxEscapeAttempt event is present (L3.7, threshold > 0)', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      yield* store.append(makeEvent(sessionId, 'host', randomUUID(), EventKind.SandboxEscapeAttempt))
      const supervisor = yield* Supervisor
      const results = yield* supervisor.evaluate(sessionId)
      const r5 = results.find(r => r.riskId === 'R5')
      expect(r5?.tripped).toBeTruthy()
      expect(r5?.currentValue).toBeGreaterThan(0)
    }),
  )

  it.effect('tripped signals emit SupervisorTrip events (L3.7)', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      yield* store.append(makeEvent(sessionId, 'host', randomUUID(), EventKind.SandboxEscapeAttempt))
      const supervisor = yield* Supervisor
      yield* supervisor.evaluate(sessionId)
      const events = yield* store.query({ sessionId })
      const trips = events.filter(e => e.kind === EventKind.SupervisorTrip && e.actor === 'supervisor')
      expect(trips.length).toBeGreaterThan(0)
    }),
  )

  it.effect('SupervisorDivergence is emitted when Monitor disagrees with Supervisor (L3.7, L3.10)', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const supervisor = yield* Supervisor
      const supervisorResults = yield* supervisor.evaluate(sessionId)
      const monitorResults: readonly SignalResult[] = supervisorResults.map(r =>
        r.riskId === 'R5' ? { ...r, currentValue: 1, tripped: true } : r,
      )
      const divergences = yield* checkSupervisorDivergence(sessionId, supervisorResults, monitorResults)
      expect(divergences).toContain('R5')
    }),
  )

  it.effect(
    'BindingDivergence is emitted when Monitor recomputes a different binding set (PAIN tool-binding-no-monitor-recomputation)',
    () =>
      Effect.gen(function* () {
        const sessionId = randomUUID()
        const store = yield* EventStore

        const toolA: ToolEntry = { description: 'A', inputSchema: {}, name: 'toolA', roles: ['georges'] }
        const toolB: ToolEntry = { description: 'B', inputSchema: {}, name: 'toolB', roles: ['georges'] }

        // Host claims both A and B are bound.
        const hostBindings: readonly ToolEntry[] = [toolA, toolB]
        // Monitor independently recomputed and only sees A (e.g. toolB never had a ToolRegistered event).
        const monitorBindings: readonly ToolEntry[] = [toolA]

        const divergences = yield* checkBindingDivergence(sessionId, hostBindings, monitorBindings)
        expect(divergences).toContain('toolB')

        const events = yield* store.query({ sessionId })
        const div = events.find(e => e.kind === EventKind.BindingDivergence && e.actor === 'monitor')
        expect(div).toBeTruthy()
      }),
  )

  it.effect('BindingDivergence reason=monitor-only when Host projection drops a tool the Monitor still sees', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      const toolA: ToolEntry = { description: 'A', inputSchema: {}, name: 'toolA', roles: ['georges'] }
      yield* checkBindingDivergence(sessionId, [], [toolA])
      const events = yield* store.query({ sessionId })
      const div = events.find(e => e.kind === EventKind.BindingDivergence)
      expect(div).toBeTruthy()
      expect((div?.payload as { reason: string }).reason).toBe('monitor-only')
    }),
  )

  it.effect(
    'checkBindingDivergence does not defect on non-JSON-safe inputSchema (PAIN binding-fingerprint-json-stringify-crash)',
    () =>
      Effect.gen(function* () {
        const sessionId = randomUUID()
        const store = yield* EventStore
        // Circular reference: JSON.stringify on this throws TypeError.
        const circular: Record<string, unknown> = {}
        circular['self'] = circular
        const tool: ToolEntry = { description: 'A', inputSchema: circular, name: 'toolA', roles: ['georges'] }
        // Should not defect; should converge to "no divergence" since the two
        // descriptors are the same reference and produce the same fingerprint.
        const divergences = yield* checkBindingDivergence(sessionId, [tool], [tool])
        expect(divergences).toEqual([])
        const events = yield* store.query({ sessionId })
        expect(events.some(e => e.kind === EventKind.BindingDivergence)).toBeFalsy()
      }),
  )

  it.effect('BindingDivergence reason=descriptor-mismatch when both have the tool but descriptors differ', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      const hostA: ToolEntry = { description: 'host-desc', inputSchema: {}, name: 'toolA', roles: ['georges'] }
      const monitorA: ToolEntry = { description: 'monitor-desc', inputSchema: {}, name: 'toolA', roles: ['georges'] }
      const divergences = yield* checkBindingDivergence(sessionId, [hostA], [monitorA])
      expect(divergences).toContain('toolA')
      const events = yield* store.query({ sessionId })
      const div = events.find(e => e.kind === EventKind.BindingDivergence)
      const payload = div?.payload as { reason: string; hostFingerprint: string; monitorFingerprint: string }
      expect(payload.reason).toBe('descriptor-mismatch')
      expect(payload.hostFingerprint).not.toBe(payload.monitorFingerprint)
    }),
  )

  it.effect(
    'checkBindingDivergence dedupes across cycles for the same (toolId, reason, fingerprints) (PAIN binding-divergence-flood)',
    () =>
      Effect.gen(function* () {
        const sessionId = randomUUID()
        const store = yield* EventStore
        const toolA: ToolEntry = { description: 'A', inputSchema: {}, name: 'toolA', roles: ['georges'] }
        // Same divergence twice in a row — second call must not append a fresh event.
        yield* checkBindingDivergence(sessionId, [toolA], [])
        yield* checkBindingDivergence(sessionId, [toolA], [])
        const events = yield* store.query({ sessionId })
        const divs = events.filter(e => e.kind === EventKind.BindingDivergence)
        expect(divs).toHaveLength(1)
      }),
  )

  it.effect('checkBindingDivergence emits NO event when Host and Monitor agree', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      const tool: ToolEntry = { description: 'A', inputSchema: {}, name: 'toolA', roles: ['georges'] }
      const divergences = yield* checkBindingDivergence(sessionId, [tool], [tool])
      expect(divergences).toEqual([])
      const events = yield* store.query({ sessionId })
      expect(events.some(e => e.kind === EventKind.BindingDivergence)).toBeFalsy()
    }),
  )

  it.effect('SupervisorDivergence event is stored in EventStore on disagreement', () =>
    Effect.gen(function* () {
      const sessionId = randomUUID()
      const store = yield* EventStore
      const supervisor = yield* Supervisor
      const supervisorResults = yield* supervisor.evaluate(sessionId)
      const monitorResults: readonly SignalResult[] = supervisorResults.map(r =>
        r.riskId === 'R2' ? { ...r, currentValue: 0.9, tripped: true } : r,
      )
      yield* checkSupervisorDivergence(sessionId, supervisorResults, monitorResults)
      const events = yield* store.query({ sessionId })
      expect(events.some(e => e.kind === EventKind.SupervisorDivergence && e.actor === 'monitor')).toBeTruthy()
    }),
  )
})
