/**
 * L3 — Assessment Frame → Test → Coverage: seed workflow (Phase 17.5).
 *
 * Re-expresses the L3 loop (docs/META-LOOPS.md) as an executable Workflow.
 * Second slice of the L2–L7 migration from `scripts/loop-health.sh` to
 * `WorkflowRunner`. Mirrors `l2CycleHuntWorkflow.ts`.
 *
 * Steps (mapping to the shell script's L3 block):
 *   stryker-mutation-score (AUTO)   — fail if Stryker score < 60 % (host
 *                                     dispatch `host:l3-mutation` reads
 *                                     `reports/mutation/mutation.json`).
 *   dep-boundaries        (HYBRID)  — clue-only: `pnpm deps:check` runs
 *                                     outside the workflow until PAIN
 *                                     `meta-loop-workflow-needs-trusted-
 *                                     shell-executor` is closed; this
 *                                     step surfaces the snapshot for the
 *                                     judge below.
 *   judge-test-rigor      (JUDGEMENT) — Claude reviews whether mutation
 *                                     score + dep-cruiser snapshot show
 *                                     a healthy assessment-frame loop.
 *
 * Execution gap (documented; tracked by PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor`): the dep-cruiser
 * AUTO branch and the coverage JUDGEMENT input both want process
 * spawning. Until a trusted shell executor lands they stay HYBRID /
 * JUDGEMENT with surfaced clues, mirroring the L2 workflow's shape.
 */
import type { Workflow } from './workflow.ts'

export const makeL3AssessmentWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-23T00:00:00.000Z',
  id: 'l3-assessment-frame',
  name: 'L3 — Assessment Frame → Test → Coverage',
  steps: [
    {
      command: 'host:l3-mutation',
      dependsOn: [],
      id: 'stryker-mutation-score',
      name: 'Stryker mutation score ≥ 60 % — fail if below (AUTO)',
      type: 'AUTO',
    },
    {
      clues: ['l3:mutation-score', 'l3:mutation-age-days', 'l3:dep-boundary-snapshot'],
      dependsOn: ['stryker-mutation-score'],
      id: 'dep-boundaries',
      name: 'Surface mutation grade + dep-boundary clues (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['dep-boundaries'],
      id: 'judge-test-rigor',
      judgeActor: 'claude',
      name: 'Judge assessment-frame health (JUDGEMENT)',
      promptTemplate:
        'Review the mutation score, artifact age, and dep-boundary snapshot. ' +
        'Are the AUTO + HYBRID signals consistent with a healthy L3 loop ' +
        '(score ≥ 80 %, artifact ≤ 7 days, 0 dep violations)? If the score ' +
        'is in the 60–80 % band, name the next concrete test to add (which ' +
        'mutant survived, and what assertion would kill it). If the artifact ' +
        'is stale, flag a follow-up to refresh `reports/mutation/mutation.json`.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-23T00:00:00.000Z',
  version: 1,
})
