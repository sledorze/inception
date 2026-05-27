/**
 * L2 — Cycle-Hunt: seed workflow definition (Phase 17.5 spike).
 *
 * Re-expresses the L2 loop (docs/META-LOOPS.md) as an executable Workflow.
 * First slice of the L2–L7 migration from `scripts/loop-health.sh` to
 * `WorkflowRunner` (TODO 17.5). Mirrors the structure of
 * `l1FrictionFixWorkflow.ts`.
 *
 * Steps (mapping to the shell script's L2 block):
 *   recency-of-last-hunt (AUTO)   — fail if last "hunt" commit > 14 days ago.
 *   surface-hunt-quality (HYBRID) — surface hunt-log frontmatter outputs[] +
 *                                    quality grade for judgement.
 *   judge-hunt-impact   (JUDGEMENT) — Claude reviews whether recent hunts
 *                                    landed enforcement (hook / dep-rule /
 *                                    oxlint-rule / pattern) or PAIN-only /
 *                                    none — the loop is closing only if
 *                                    enforcement is fired.
 *
 * surface-hunt-quality waits for recency-of-last-hunt. judge-hunt-impact
 * waits last.
 *
 * Execution gap (documented; tracked by PAIN
 * `meta-loop-workflow-needs-trusted-shell-executor`): AUTO step's `command`
 * is dispatched to `SandboxExecutor` which cannot reach git history /
 * filesystem in production. The shell script's L2 logic is wrapped here as
 * a definition; runtime execution against the real adapter requires a new
 * driven port for host-trusted commands. Spike intent: validate the shape
 * + seed registration, identical to the L1 workflow's current state.
 */
import { makeBriefRef, makeToolName } from './identifiers.ts'
import type { Workflow } from './workflow.ts'

const JUDGE_BRIEF = makeBriefRef(new URL('../bootstrap/briefs/judge-hunt-impact.md', import.meta.url).pathname)

export const makeL2CycleHuntWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-23T00:00:00.000Z',
  id: 'l2-cycle-hunt',
  name: 'L2 — Cycle-Hunt',
  steps: [
    {
      command: 'host:l2-recency',
      dependsOn: [],
      id: 'recency-of-last-hunt',
      name: 'Last hunt within 14 days — fail if older (AUTO)',
      type: 'AUTO',
    },
    {
      clues: ['hunt:last-commit-sha', 'hunt:days-since', 'hunt:log-outputs', 'hunt:quality-grade'],
      dependsOn: ['recency-of-last-hunt'],
      id: 'surface-hunt-quality',
      name: 'Surface hunt-log frontmatter outputs + quality grade (HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-hunt-quality'],
      facet: {
        brief: JUDGE_BRIEF,
        tools: [makeToolName('list-pain-items'), makeToolName('open-pain-item')],
      },
      id: 'judge-hunt-impact',
      judgeActor: 'claude',
      name: 'Judge whether recent hunts landed enforcement (JUDGEMENT)',
      promptTemplate:
        'Review the recent hunt commits and their hunt-log outputs[]. Did they ' +
        'land enforcement (hook / dep-rule / oxlint-rule / pattern), or only ' +
        'PAIN-only / none? A hunt loop only closes when enforcement fires — ' +
        'doc-only outputs mean the next agent re-derives the same friction. ' +
        'If you detect a sequence of PAIN-only hunts, call open-pain-item.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-23T00:00:00.000Z',
  version: 1,
})
