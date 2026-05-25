/**
 * L4 — Supervisor → Monitor → Divergence: seed workflow (Phase 17.5).
 *
 * Re-expresses the L4 loop (docs/META-LOOPS.md) as an executable Workflow.
 * Part of the L2–L7 migration from `scripts/loop-health.sh` to `WorkflowRunner`.
 * Mirrors `l2CycleHuntWorkflow.ts` + `l3AssessmentWorkflow.ts`.
 *
 * L4 is fully pending production traffic — no AUTO steps are possible yet.
 * All steps are HYBRID + JUDGEMENT only, surfacing clues for the judge to
 * assess loop health.
 *
 * Steps:
 *   surface-monitor-liveness  (HYBRID)    — surface monitor running + divergence
 *                                           event counts as clues.
 *   surface-divergence-rate   (HYBRID)    — surface risk-signal coverage gap clues.
 *   judge-single-watcher-risk (JUDGEMENT) — Claude reviews loop-breaking conditions:
 *                                           absent Monitor, rising divergence rate,
 *                                           signal coverage gaps.
 *
 * Execution gap: L4 requires production traffic (Georges running cycles,
 * Supervisor computing risk signals, Monitor recomputing). These steps are
 * HYBRID / JUDGEMENT until that traffic exists.
 */
import type { Workflow } from './workflow.ts'

export const makeL4SupervisorMonitorWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-24T00:00:00.000Z',
  id: 'l4-supervisor-monitor',
  name: 'L4 — Supervisor → Monitor → Divergence',
  steps: [
    {
      clues: ['l4:monitor-running', 'l4:divergence-event-count-24h', 'l4:last-divergence-at'],
      dependsOn: [],
      id: 'surface-monitor-liveness',
      name: 'Surface Monitor liveness + divergence event count (HYBRID)',
      type: 'HYBRID',
    },
    {
      clues: ['l4:risk-signals-registered', 'l4:risk-signals-in-monitor', 'l4:coverage-gap-count'],
      dependsOn: ['surface-monitor-liveness'],
      id: 'surface-divergence-rate',
      name: 'Surface divergence rate + risk-signal coverage gap (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-divergence-rate'],
      id: 'judge-single-watcher-risk',
      judgeActor: 'claude',
      name: 'Judge single-watcher risk (JUDGEMENT)',
      promptTemplate:
        'Review the Monitor liveness + divergence event counts + risk-signal coverage gap. ' +
        'Three conditions each constitute a silent loop break: ' +
        '(1) Monitor not running — absent Monitor is not a green signal, it is a missing watcher; ' +
        '(2) divergence rate rising with no corresponding PAIN items — that is a coverage gap in the fix loop; ' +
        '(3) risk signals added to §3.5 without being added to the Monitor compute set — the Monitor is ' +
        'watching a stale subset. Flag any of these as a new PAIN item.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-24T00:00:00.000Z',
  version: 1,
})
