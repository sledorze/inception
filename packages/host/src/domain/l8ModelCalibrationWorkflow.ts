/**
 * L8 model-calibration workflow: probe unsampled models to seed the ROI pipeline (TODO 17.7).
 *
 * Steps:
 *   run-calibration (AUTO) — checks LlmCallCompleted counts per model; for models
 *                             below MIN_SAMPLES, runs canned prompts to generate baseline data.
 *
 * Runs before l8-model-roi in BOOT_WORKFLOWS so the first ROI cycle has data.
 */
import type { Workflow } from './workflow.ts'

export const makeL8ModelCalibrationWorkflow = (): Workflow => ({
  authoredBy: 'claude',
  createdAt: '2026-05-25T00:00:00.000Z',
  id: 'l8-model-calibration',
  name: 'L8 — Model calibration probe',
  steps: [
    {
      command: 'host:l8-model-calibration',
      dependsOn: [],
      id: 'run-calibration',
      name: 'Probe model(s) below MIN_SAMPLES threshold',
      type: 'AUTO',
    },
  ],
  trigger: { kind: 'manual' },
  updatedAt: '2026-05-25T00:00:00.000Z',
  version: 1,
})
