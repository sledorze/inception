/**
 * Unit tests for Monitor independent binding recomputation (L3.7).
 * See packages/monitor/src/bindings.ts.
 */
import { describe, expect, it } from 'vitest'
import type { ObservedEvent } from '@app/host/src/ports/driving/ObservabilityGateway.ts'
import { computeBindings } from '../../src/bindings.ts'

const makeRegistered = (
  toolId: string,
  description = toolId,
  roles: readonly string[] = ['georges'],
): ObservedEvent => ({
  actor: 'host',
  contentHash: 'h',
  correlationId: `c-${toolId}`,
  id: `e-${toolId}`,
  kind: 'ToolRegistered',
  occurredAt: new Date().toISOString(),
  payload: { description, inputSchema: {}, roles, toolId },
  prevHash: '',
  schemaV: 1,
  sessionId: 'sess-1',
  storyRef: 'S1',
})

describe('Monitor bindings — independent recomputation (L3.7)', () => {
  it('empty event stream yields no bindings', () => {
    expect(computeBindings([])).toEqual([])
  })

  it('ignores events that are not ToolRegistered', () => {
    const events = [{ ...makeRegistered('toolA'), kind: 'ToolResultObserved' }]
    expect(computeBindings(events)).toEqual([])
  })

  it('folds last-writer-wins by toolId', () => {
    const events = [makeRegistered('toolA', 'first'), makeRegistered('toolA', 'second')]
    const result = computeBindings(events)
    expect(result).toHaveLength(1)
    expect(result[0]?.description).toBe('second')
  })

  it('orders by occurredAt before folding (PAIN monitor-bindings-assumes-chronological-order)', () => {
    // Adapter returns events newest-first; computeBindings must still resolve
    // "second" (the chronologically last write) as the winner.
    const first = { ...makeRegistered('toolA', 'first'), occurredAt: '2026-01-01T00:00:00.000Z' }
    const second = { ...makeRegistered('toolA', 'second'), occurredAt: '2026-02-01T00:00:00.000Z' }
    const reversed = [second, first]
    const result = computeBindings(reversed)
    expect(result).toHaveLength(1)
    expect(result[0]?.description).toBe('second')
  })

  it('skips events with a malformed payload (no toolId)', () => {
    const broken = { ...makeRegistered('toolA'), payload: { description: 'x', roles: [] } }
    expect(computeBindings([broken])).toEqual([])
  })
})
