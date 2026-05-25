/**
 * Canned prompt suite for the L8 model calibration probe.
 * Fixed prompts — low complexity to bound latency/tokens during cold-start probing.
 * Three prompts gives MIN_SAMPLES baseline data per model in one calibration run.
 */
export const llmCalibrationSuite: readonly string[] = [
  'Reply with the single word "ready".',
  'What is 2 + 2? Reply with the number only.',
  'Name one primary colour. Reply with the colour name only.',
] as const
