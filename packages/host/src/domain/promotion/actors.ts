/**
 * Improvement actors for the L5 promotion snapshot. User / host / supervisor
 * / monitor / witness are infrastructure roles and intentionally excluded
 * from per-actor breakdowns.
 */

export const PER_ACTOR_KEYS = ['georges', 'alfred', 'claude'] as const
export type PromotionActor = (typeof PER_ACTOR_KEYS)[number]

export const isPromotionActor = (a: string): a is PromotionActor => PER_ACTOR_KEYS.includes(a as PromotionActor)
