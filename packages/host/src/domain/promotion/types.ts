/**
 * Shared types for the L5 promotion snapshot.
 *
 * Kept in a leaf so `grade.ts` (policy) and `snapshot.ts` (aggregator)
 * both depend on the same type without cycling.
 */
import type { PromotionActor } from './actors.ts'

export type PerActorMetrics = {
  readonly actor: PromotionActor
  /** Currently-open WorkingMethodEditProposed (no AgentMdAmended / WorkingMethodEditRejected). */
  readonly activeWorkingMethodEdits: number
  /** WorkingMethodEditProposed within the last 24 h. */
  readonly proposed24h: number
  /** AgentMdAmended within the last 24 h. */
  readonly approved24h: number
}

export type PromotionMetricsSnapshot = {
  readonly proposed: number
  readonly promoted: number
  readonly rejected: number
  /** Age of the oldest CapabilityProposed without a matching Promoted / Rejected. */
  readonly oldestUnresolvedAgeDays: number
  readonly perActor: ReadonlyArray<PerActorMetrics>
}

export type PromotionGrade = 'pass-auto' | 'hybrid-low' | 'auto-fail'
