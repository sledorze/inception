/**
 * Smoke test for domain/eventToolBindingPayloads (L3.7, P85 split out of events.ts).
 * Functional coverage of these schemas happens in admitBindings /
 * bindingDivergence / publishToolSnapshot tests; this file exists so the
 * modularity ratchet's coverage-map gate (every domain module imported by a
 * test) stays green.
 */
import { Effect, Schema } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import {
  BindingDivergencePayload,
  BindingRejectedPayload,
  ToolRegisteredPayload,
  ToolSnapshotPublishedPayload,
} from '../../src/domain/eventToolBindingPayloads.ts'

describe('eventToolBindingPayloads — schema decode smoke', () => {
  const decodes = <A, I>(schema: Schema.Schema<A, I>, raw: unknown, label: string) =>
    it.effect(`${label} accepts a representative payload`, () =>
      Effect.gen(function* () {
        const result = yield* Schema.decodeUnknownEffect(schema)(raw)
        expect(result).toBeDefined()
      }),
    )

  decodes(
    ToolRegisteredPayload,
    { description: 'desc', inputSchema: {}, roles: ['georges'], toolId: 'tool-a' },
    'ToolRegisteredPayload',
  )
  decodes(
    BindingRejectedPayload,
    { correlationId: 'c-1', reason: 'sig-missing', toolId: 'tool-a' },
    'BindingRejectedPayload',
  )
  decodes(
    ToolSnapshotPublishedPayload,
    { tools: [{ description: 'd', inputSchema: {}, name: 'tool-a', roles: ['georges'] }] },
    'ToolSnapshotPublishedPayload',
  )
  decodes(
    BindingDivergencePayload,
    { hostFingerprint: 'h', monitorFingerprint: null, reason: 'monitor-only', toolId: 'tool-a' },
    'BindingDivergencePayload',
  )
})
