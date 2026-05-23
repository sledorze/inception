/**
 * L5 — Capability Proposal → Promotion: seed workflow (Phase 17.5).
 *
 * Third slice of the L2–L7 migration from `scripts/loop-health.sh` to
 * `WorkflowRunner`. Mirrors `l2CycleHuntWorkflow.ts` + `l3AssessmentWorkflow.ts`.
 *
 * Steps (mapping to the shell script's L5 block):
 *   review-backlog-age (AUTO)   — fail if oldest unresolved
 *                                 CapabilityProposed > STALE_REVIEW_DAYS
 *                                 (dispatch `host:l5-promotion`).
 *   per-actor-metrics  (HYBRID) — surface proposed/promoted/rejected
 *                                 totals + per-actor 24 h breakdown as
 *                                 clues.
 *   judge-loop-closing (JUDGEMENT) — Claude reviews whether the
 *                                 capability-proposal loop is actually
 *                                 closing (Alfred / Georges-driven
 *                                 promotions vs. Claude-only).
 *
 * Upgrade over the shell script: L5 in `loop-health.sh` has no AUTO
 * fail condition today (it only reports `X/Y proposals promoted`).
 * The Workflow primitive lets us cross-correlate CapabilityProposed
 * with Promoted / CapabilityRejected by `proposalId`, yielding the
 * stale-review-backlog signal — a real loop-not-closing detector.
 */
import type { Workflow } from './workflow.ts'

export const makeL5PromotionWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-23T00:00:00.000Z',
  id: 'l5-capability-promotion',
  name: 'L5 — Capability Proposal → Promotion',
  steps: [
    {
      command: 'host:l5-promotion',
      dependsOn: [],
      id: 'review-backlog-age',
      name: 'Oldest unresolved proposal ≤ 30 days — fail if stale (AUTO)',
      type: 'AUTO',
    },
    {
      clues: [
        'l5:proposed-total',
        'l5:promoted-total',
        'l5:rejected-total',
        'l5:oldest-unresolved-age-days',
        'l5:per-actor-active',
        'l5:per-actor-proposed-24h',
        'l5:per-actor-approved-24h',
      ],
      dependsOn: ['review-backlog-age'],
      id: 'per-actor-metrics',
      name: 'Surface promotion totals + per-actor 24 h breakdown (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['per-actor-metrics'],
      id: 'judge-loop-closing',
      judgeActor: 'claude',
      name: 'Judge whether the proposal loop is actually closing (JUDGEMENT)',
      promptTemplate:
        'Review the promotion totals + per-actor 24 h breakdown. Is the loop ' +
        'closing — i.e., are Georges and Alfred driving promotions, or is ' +
        'Claude the only promoter? Flag actor starvation (proposed_24h ≫ ' +
        'approved_24h for an actor) or skew (one actor monopolising the ' +
        'queue). If the backlog snapshot is healthy but proposals are zero, ' +
        'note that Phase-4-only — production traffic accumulates from here.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-23T00:00:00.000Z',
  version: 1,
})
