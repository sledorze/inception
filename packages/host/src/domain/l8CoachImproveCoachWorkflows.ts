/**
 * L8 — Coach → Improve → Coached Workflows: seed meta-meta workflow (TODO 17.6).
 *
 * Re-expresses the L8 meta-loop (docs/META-LOOPS.md) as an executable Workflow.
 * Operates one level above L1–L7: it inspects the fitness of the coached
 * workflows themselves and proposes edits when they underperform.
 *
 * Steps:
 *   check-fitness-drift   (AUTO)      — R9 Pearson gate. Fails if any L1–L7
 *                                       workflow's successRate ↔ georgesAcceptanceRate
 *                                       correlation drops below 0.5. Vacuously passes
 *                                       until acceptance-rate data flows in.
 *   surface-fitness-rankings (HYBRID) — Expose FitnessLedger aggregates for all
 *                                       coached workflows as triage clues.
 *   judge-and-propose-improvement (JUDGEMENT) — Claude reviews fitness data and
 *                                       proposes a workflow edit or files a PAIN item.
 *
 * Trigger: manual initially; idle-tick binding is a future slice (TODO 17.7).
 */
import type { Workflow } from './workflow.ts'

export const makeL8CoachImproveCoachWorkflows = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-25T00:00:00.000Z',
  id: 'l8-coach-improve-coach-workflows',
  name: 'L8 — Coach → Improve → Coached Workflows',
  steps: [
    {
      command: 'host:l8-fitness-drift-check',
      dependsOn: [],
      id: 'check-fitness-drift',
      name: 'R9 Pearson gate — fitness drift check across L1–L7 workflows',
      type: 'AUTO',
    },
    {
      clues: ['l8:workflow-fitness-rankings', 'l8:workflows-below-success-threshold', 'l8:mean-latency-by-workflow'],
      dependsOn: ['check-fitness-drift'],
      id: 'surface-fitness-rankings',
      name: 'Surface L1–L7 workflow fitness rankings for triage (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-fitness-rankings'],
      id: 'judge-and-propose-improvement',
      judgeActor: 'claude',
      name: 'Propose workflow improvement based on fitness data (JUDGEMENT)',
      promptTemplate:
        'Review the fitness rankings for the coached workflows (L1–L7). ' +
        'Focus on the worst-performing workflow (lowest mean successRate). ' +
        'If any workflow has successRate < 0.5 over its last 10 runs, propose a concrete ' +
        'edit to its step definitions to address the failure pattern. ' +
        'If the R9 Pearson check flagged a FitnessDrift event, investigate the correlation ' +
        'breakdown and propose a corrective change. ' +
        'Output your recommendation as a PAIN item if a structural problem is found, ' +
        'or as a TODO item if it requires a future slice.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-25T00:00:00.000Z',
  version: 1,
})
