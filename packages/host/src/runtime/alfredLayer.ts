/**
 * Alfred session layer override (S5, AL.3).
 *
 * Provides two service overrides for Alfred's daemon fiber:
 *   1. GeorgesToolkit — rebuilt with a restricted PolicyGate (read-traces, propose-working-method-edit,
 *      generate-report). GeorgesToolkitLive captures PolicyGate at build time, so we rebuild the toolkit
 *      layer here with the restricted gate rather than trying to override it at call time (AL.3).
 *   2. CurrentSessionActor — 'alfred' so all store.append calls carry actor:'alfred' (§9).
 *
 * Applied via Effect.provide(alfredOverrideLayer) on the forked daemon in main.ts.
 * The outer runtime (fullLayer) supplies EventStore, ToolRegistry, WorkspaceMount, etc.
 */
import { Layer } from 'effect'
import { InMemoryPolicyGate } from '../adapters/driven/InMemoryPolicyGate.ts'
import { GeorgesToolkitLive } from '../adapters/driving/GeorgesToolkit.ts'
import type { AgentActor } from '../domain/tracing.ts'
import { CurrentSessionActor } from '../domain/tracing.ts'

const ALFRED_PERMITTED_TOOLS = [
  'define-pain-tag',
  'generate-report',
  'list-pain-items',
  'list-pain-tags',
  'open-pain-item',
  'propose-working-method-edit',
  'read-traces',
  'tag-pain-item',
] as const

// Restricted toolkit: same implementation as production but PolicyGate permits only Alfred's 3 tools.
const alfredToolkitLayer = GeorgesToolkitLive.pipe(Layer.provide(InMemoryPolicyGate.layer(ALFRED_PERMITTED_TOOLS)))

export const alfredOverrideLayer = Layer.mergeAll(
  alfredToolkitLayer,
  Layer.succeed(CurrentSessionActor, 'alfred' as AgentActor),
)
