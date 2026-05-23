/**
 * Public barrel for the L5 promotion-metrics module.
 *
 * External code (outside `domain/promotion/`) MUST import from this
 * file — deep imports into internals are blocked by the
 * `promotion-internals-private` dep-cruiser rule (see
 * `packages/arch-dsl/src/model.ts`). Adding a symbol to the public
 * surface = adding a line here.
 */
export { PER_ACTOR_KEYS, type PromotionActor } from './actors.ts'
export type { EventLike } from './eventLike.ts'
export { gradePromotionMetrics, STALE_REVIEW_DAYS } from './grade.ts'
export { computePromotionMetrics } from './snapshot.ts'
export type { PerActorMetrics, PromotionGrade, PromotionMetricsSnapshot } from './types.ts'
