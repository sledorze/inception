/**
 * L1 — Friction → Fix: seed workflow definition (Phase 17.2).
 *
 * Re-expresses the L1 loop (docs/META-LOOPS.md) as an executable Workflow with
 * typed AUTO / HYBRID / JUDGEMENT steps, closing the structural gaps identified
 * in docs/META-LOOPS-AUDIT.md Part 2:
 *
 *   C1 (AUTO)    — count-open-pain: fail if open PAIN count > 4.
 *   C3/C4 (HYBRID) — surface-unclosed-items: expose age, count, violations for
 *                  a judge to triage (automation surfaces clues; judge interprets).
 *   C2/C8 (JUDGEMENT) — judge-archive-quality: named Claude actor reviews recent
 *                  closures for drift (stale paths, missing tests, wrong files).
 *
 * surface-unclosed-items waits for count-open-pain. judge-archive-quality waits last.
 *
 * Archive-format validation (formerly C9 AUTO) was retired with S19: PAIN closures
 * are now PainItemArchived events with typed payloads; testPath shape is checked
 * at the gateway boundary rather than by parsing MD prose.
 */
import type { Workflow } from './workflow.ts'

export const makeL1FrictionFixWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-21T00:00:00.000Z',
  id: 'l1-friction-fix',
  name: 'L1 — Friction → Fix',
  steps: [
    {
      command: 'scripts/loop-health.sh --l1-open-count',
      dependsOn: [],
      id: 'count-open-pain',
      name: 'Count open PAIN items — fail if > 4 (C1/C6)',
      type: 'AUTO',
    },
    {
      clues: ['pain:open-count', 'pain:archive-violations', 'pain:oldest-item-age', 'pain:items-without-test-citation'],
      dependsOn: ['count-open-pain'],
      id: 'surface-unclosed-items',
      name: 'Surface open PAIN items for triage (C3/C4 HYBRID)',
      type: 'HYBRID',
    },
    {
      dependsOn: ['surface-unclosed-items'],
      id: 'judge-archive-quality',
      judgeActor: 'claude',
      name: 'Judge archive closure quality (C2/C8 JUDGEMENT)',
      promptTemplate:
        'Review the recently archived PAIN items. Are their cited tests real, ' +
        'passing, and at the correct path? Flag any drift: stale paths, missing ' +
        'tests, wrong file locations. Summarise findings as a PAIN item if a ' +
        'new pattern is found.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-21T00:00:00.000Z',
  version: 1,
})
