/**
 * Pure ROI reduction: groups LlmCallCompleted payloads by model and computes
 * avgLatencyMs, p95LatencyMs, successRate, totalTokens, callCount.
 */
import type { LlmCallCompletedPayload } from '../../domain/events.ts'

export interface ModelRoiMetrics {
  readonly avgLatencyMs: number
  readonly callCount: number
  readonly model: string
  readonly p95LatencyMs: number
  readonly successRate: number
  readonly totalTokens: number
}

// LlmCallCompletedPayload type — its `Type` field
type Payload = typeof LlmCallCompletedPayload.Type

export function computeModelRoi(payloads: readonly Payload[]): readonly ModelRoiMetrics[] {
  const byModel = new Map<string, { durations: number[]; tokens: number[]; successes: number }>()
  for (const p of payloads) {
    let entry = byModel.get(p.model)
    if (entry === undefined) {
      entry = { durations: [], successes: 0, tokens: [] }
      byModel.set(p.model, entry)
    }
    entry.durations.push(p.durationMs)
    entry.tokens.push((p.promptTokens ?? 0) + (p.completionTokens ?? 0))
    if (p.success) {
      entry.successes++
    }
  }
  return [...byModel.entries()].map(([model, { durations, tokens, successes }]) => {
    const sorted = [...durations].sort((a, b) => a - b)
    const p95 = sorted[Math.min(Math.max(0, Math.ceil(sorted.length * 0.95) - 1), sorted.length - 1)] ?? 0
    const avg = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0
    return {
      avgLatencyMs: avg,
      callCount: durations.length,
      model,
      p95LatencyMs: p95,
      successRate: durations.length > 0 ? successes / durations.length : 0,
      totalTokens: tokens.reduce((a, b) => a + b, 0),
    }
  })
}
