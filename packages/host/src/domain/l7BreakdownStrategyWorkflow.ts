/**
 * L7 — Breakdown Strategy → Tracked TODO → /goal Self-Refinement:
 * seed workflow (Phase 17.5).
 *
 * Re-expresses the L7 loop (docs/META-LOOPS.md) as an executable Workflow.
 * Part of the L2–L7 migration from `scripts/loop-health.sh` to `WorkflowRunner`.
 * Mirrors `l2CycleHuntWorkflow.ts` + `l3AssessmentWorkflow.ts`.
 *
 * L7 has no automated metric yet — measured by manual review + session-start
 * hook. Steps are HYBRID + JUDGEMENT only.
 *
 * Steps:
 *   surface-breakdown-signals (HYBRID)    — surface recent TODO open/started counts
 *                                           + spike-before-breakdown ratio as clues.
 *   judge-breakdown-discipline (JUDGEMENT) — Claude reviews the 7 degradation signals
 *                                           from docs/META-LOOPS.md §L7.
 */
import type { Workflow } from './workflow.ts'

export const makeL7BreakdownStrategyWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-24T00:00:00.000Z',
  id: 'l7-breakdown-strategy',
  name: 'L7 — Breakdown Strategy → Tracked TODO',
  steps: [
    {
      clues: ['l7:recent-todo-opened-count', 'l7:recent-todo-started-count', 'l7:spikes-before-breakdowns'],
      dependsOn: [],
      id: 'surface-breakdown-signals',
      name: 'Surface recent TODO open/started counts + spike ratio (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-breakdown-signals'],
      id: 'judge-breakdown-discipline',
      judgeActor: 'claude',
      name: 'Judge breakdown discipline against 7 degradation signals (JUDGEMENT)',
      promptTemplate:
        'Review the recent TODO + spike signals against the seven L7 degradation signals ' +
        '(each is a loop failure, not a style nit): ' +
        '(1) A slice was broken down before its securing spike produced findings. ' +
        '(2) A blast-radius analysis was skipped before a strategic refactor commit. ' +
        '(3) Work was executed but not persisted as a numbered TODO item via MCP open-todo-item. ' +
        '(4) A validated planning method was not captured into CLAUDE.md / .claude/patterns/ within the same phase. ' +
        '(5) The /goal loop picks up work that has no corresponding todo event. ' +
        '(6) A breakdown has more slices than the securing spike found unknowns (over-breakdown). ' +
        '(7) A spike produced only findings and no recommendation (spike that does not close). ' +
        'Flag any signal present as a new PAIN item with the specific degradation described.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-24T00:00:00.000Z',
  version: 1,
})
