/**
 * L8 model-ROI workflow: compute per-model latency/success/token aggregates (TODO 17.7).
 *
 * Steps:
 *   compute-roi  (AUTO) — queries LlmCallCompleted events over 7 days, emits L8ModelRoiComputed.
 *   judge-roi    (JUDGEMENT) — Claude reviews per-model ROI and recommends routing policy changes.
 */
import type { Workflow } from './workflow.ts'

export const makeL8ModelRoiWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-25T00:00:00.000Z',
  id: 'l8-model-roi',
  name: 'L8 — Model ROI evaluation',
  steps: [
    {
      command: 'host:l8-model-roi',
      dependsOn: [],
      id: 'compute-roi',
      name: 'Compute per-model ROI from LlmCallCompleted events',
      type: 'AUTO',
    },
    {
      dependsOn: ['compute-roi'],
      id: 'judge-roi',
      judgeActor: 'claude',
      name: 'Review per-model ROI and recommend routing policy (JUDGEMENT)',
      promptTemplate:
        'Review the latest L8ModelRoiComputed event payload. ' +
        'For each model, consider: avgLatencyMs (lower is better), successRate (higher is better), ' +
        'totalTokens (proxy for cost). ' +
        'If one model clearly outperforms others across all dimensions, recommend updating ' +
        'StaticLlmRouter to prefer it. ' +
        'If the data is insufficient (< 10 calls per model), note it and recommend running ' +
        'the calibration workflow first.',
      type: 'JUDGEMENT',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-25T00:00:00.000Z',
  version: 1,
})
