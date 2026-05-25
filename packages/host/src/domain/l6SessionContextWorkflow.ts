/**
 * L6 — Session Context → Orientation: seed workflow (Phase 17.5).
 *
 * Re-expresses the L6 loop (docs/META-LOOPS.md) as an executable Workflow.
 * Part of the L2–L7 migration from `scripts/loop-health.sh` to `WorkflowRunner`.
 * Mirrors `l2CycleHuntWorkflow.ts` + `l3AssessmentWorkflow.ts`.
 *
 * L6 measures session orientation quality: does `session-context.sh` inject
 * the right top PAIN + next TODO at SessionStart? Steps are HYBRID + JUDGEMENT
 * — no automated metric exists yet for token cost or orientation latency.
 *
 * Steps:
 *   surface-pain-top    (HYBRID)    — surface top PAIN item id, title, count.
 *   surface-next-todo   (HYBRID)    — surface next TODO id, status, title.
 *   judge-hook-staleness (JUDGEMENT) — Claude reviews whether the injected
 *                                     context matches actual blockers.
 */
import type { Workflow } from './workflow.ts'

export const makeL6SessionContextWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-24T00:00:00.000Z',
  id: 'l6-session-context',
  name: 'L6 — Session Context → Orientation',
  steps: [
    {
      clues: ['l6:top-pain-id', 'l6:top-pain-title', 'l6:pain-count'],
      dependsOn: [],
      id: 'surface-pain-top',
      name: 'Surface top PAIN item + open count (HYBRID)',
      type: 'HYBRID',
    },
    {
      clues: ['l6:next-todo-id', 'l6:next-todo-status', 'l6:next-todo-title'],
      dependsOn: ['surface-pain-top'],
      id: 'surface-next-todo',
      name: 'Surface next TODO item (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-next-todo'],
      id: 'judge-hook-staleness',
      judgeActor: 'claude',
      name: 'Judge session-context hook staleness (JUDGEMENT)',
      promptTemplate:
        'Review the top PAIN item + next TODO item surfaced above. ' +
        'Three questions each reveal a loop failure: ' +
        '(1) Does the top PAIN item match what is actually blocking progress on the current branch? ' +
        '(2) Is the next TODO the right one — or is there a higher-priority unlabelled item? ' +
        '(3) Is the session hook advertising a solved problem? ' +
        'Stale injection is silent; only this comparison reveals it. ' +
        'Flag any mismatch as a new PAIN item with the specific staleness described.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-24T00:00:00.000Z',
  version: 1,
})
