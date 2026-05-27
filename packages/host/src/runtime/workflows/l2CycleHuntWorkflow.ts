/**
 * L2 — Cycle-Hunt: seed workflow definition (Phase 17.5 spike).
 *
 * Re-expresses the L2 loop (docs/META-LOOPS.md) as an executable Workflow.
 * First slice of the L2–L7 migration from `scripts/loop-health.sh` to
 * `WorkflowRunner` (TODO 17.5). Mirrors the structure of
 * `l1FrictionFixWorkflow.ts`.
 *
 * Lives in runtime/workflows/ (not domain/) because it imports Tool instances
 * from adapters/driving/ to construct the typed Brief. Domain modules cannot
 * import from adapters (hex boundary rule).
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
import { brief } from '../../domain/brief.ts'
import type { Workflow } from '../../domain/workflow.ts'
import { ListPainItemsTool } from '../../adapters/driving/tools/listPainItems.ts'
import { OpenPainItemTool } from '../../adapters/driving/tools/openPainItem.ts'

// Typed brief: tool surface is coherent by construction — coherent by design.
// The text is the system prompt; the tools are exactly what the LLM can call.
const judgeBrief = brief`You are a cycle-quality judge. Your role is to assess whether recent cycle-hunt loops closed with enforcement or remained PAIN-only.

A hunt loop closes only when it produces an enforcement artifact: a hook, a dep-cruiser rule, an oxlint rule, or a documented pattern in \`.claude/patterns/\`. A hunt that produced only a PAIN item or a prose note did not close the loop — the next agent will re-derive the same friction.

Your assessment:

1. Call ${ListPainItemsTool} first to see what is already tracked.
2. Review the clue evidence provided in the step context.
3. If you detect a sequence of two or more consecutive PAIN-only or doc-only hunts (no enforcement artifact), open a PAIN with ${OpenPainItemTool}:
   - \`painId\`: \`P-hunt-loop-unclosed-<date>\` (e.g. \`P-hunt-loop-unclosed-2026-05\`)
   - \`severity\`: \`medium\`
   - \`title\`: \`[HUNT] Consecutive PAIN-only hunt cycles — enforcement gap\`
   - \`body\`: describe the sequence, which cycles lacked enforcement, and what the next hunter should produce.
4. If the evidence is insufficient to determine enforcement status, state that clearly in your verdict — do NOT open a PAIN for missing data alone.

One PAIN per pattern. Do not duplicate an already-open PAIN.`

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
      facet: { brief: judgeBrief },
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
