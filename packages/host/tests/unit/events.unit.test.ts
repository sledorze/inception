/**
 * Decode round-trip tests for new S17 event payload schemas (17.exec.1).
 * Each payload schema must encode and decode without error.
 */
import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import {
  EventKind,
  WorkflowClueSurfacedPayload,
  WorkflowJudgementRenderedPayload,
  WorkflowRunRequestedPayload,
} from '../../src/domain/events.ts'
import {
  LlmCallCompletedPayload,
  L8ModelCalibrationRanPayload,
  L8ModelRoiComputedPayload,
} from '../../src/domain/eventLlmPayloads.ts'

describe('EventKind constants — S17 additions', () => {
  it('WorkflowRunRequested is defined', () => {
    expect(EventKind.WorkflowRunRequested).toBe('WorkflowRunRequested')
  })
  it('WorkflowClueSurfaced is defined', () => {
    expect(EventKind.WorkflowClueSurfaced).toBe('WorkflowClueSurfaced')
  })
  it('WorkflowJudgementRendered is defined', () => {
    expect(EventKind.WorkflowJudgementRendered).toBe('WorkflowJudgementRendered')
  })
})

describe('WorkflowRunRequestedPayload — decode round-trip', () => {
  it('accepts a valid payload', () => {
    const raw = { correlationId: 'corr-1', runId: 'run-1', workflowId: 'l1-friction-fix' }
    const result = Schema.decodeUnknownSync(WorkflowRunRequestedPayload)(raw)
    expect(result.runId).toBe('run-1')
    expect(result.workflowId).toBe('l1-friction-fix')
  })

  it('rejects a payload missing runId', () => {
    expect(() => Schema.decodeUnknownSync(WorkflowRunRequestedPayload)({ workflowId: 'x' })).toThrow()
  })
})

describe('WorkflowClueSurfacedPayload — decode round-trip', () => {
  it('accepts a valid payload', () => {
    const raw = {
      clueId: 'pain:open-count',
      runId: 'run-2',
      snapshot: { openCount: 3 },
      stepId: 'surface-unclosed-items',
      workflowId: 'l1-friction-fix',
    }
    const result = Schema.decodeUnknownSync(WorkflowClueSurfacedPayload)(raw)
    expect(result.clueId).toBe('pain:open-count')
    expect((result.snapshot as Record<string, number>)['openCount']).toBe(3)
  })

  it('rejects a payload missing clueId', () => {
    expect(() =>
      Schema.decodeUnknownSync(WorkflowClueSurfacedPayload)({
        runId: 'r',
        snapshot: {},
        stepId: 's',
        workflowId: 'w',
      }),
    ).toThrow()
  })
})

describe('WorkflowJudgementRenderedPayload — decode round-trip', () => {
  it('accepts a valid payload', () => {
    const raw = {
      judgeActor: 'claude',
      runId: 'run-3',
      stepId: 'judge-archive-quality',
      verdict: 'All archive entries look good.',
      workflowId: 'l1-friction-fix',
    }
    const result = Schema.decodeUnknownSync(WorkflowJudgementRenderedPayload)(raw)
    expect(result.judgeActor).toBe('claude')
    expect(result.verdict).toBe('All archive entries look good.')
  })

  it('rejects a payload missing verdict', () => {
    expect(() =>
      Schema.decodeUnknownSync(WorkflowJudgementRenderedPayload)({
        judgeActor: 'claude',
        runId: 'r',
        stepId: 's',
        workflowId: 'w',
      }),
    ).toThrow()
  })
})

describe('LlmCallCompletedPayload — decode round-trip', () => {
  it('accepts a valid success payload', () => {
    const raw = { completionTokens: 100, durationMs: 250, model: 'test-model', promptTokens: 50, success: true }
    const result = Schema.decodeUnknownSync(LlmCallCompletedPayload)(raw)
    expect(result.model).toBe('test-model')
    expect(result.success).toBe(true)
  })
  it('accepts a failure payload without token counts', () => {
    const raw = { durationMs: 50, errorClass: 'TimeoutError', model: 'test-model', success: false }
    const result = Schema.decodeUnknownSync(LlmCallCompletedPayload)(raw)
    expect(result.success).toBe(false)
    expect(result.errorClass).toBe('TimeoutError')
  })
})

describe('L8ModelCalibrationRanPayload — decode round-trip', () => {
  it('accepts a valid payload', () => {
    const raw = { models: [{ callCount: 3, model: 'a' }], needsProbing: ['b'] }
    const result = Schema.decodeUnknownSync(L8ModelCalibrationRanPayload)(raw)
    expect(result.needsProbing).toContain('b')
  })
})

describe('L8ModelRoiComputedPayload — decode round-trip', () => {
  it('accepts a valid payload', () => {
    const raw = {
      models: [{ avgLatencyMs: 200, callCount: 10, model: 'a', p95LatencyMs: 400, successRate: 0.9, totalTokens: 500 }],
      windowMs: 604800000,
    }
    const result = Schema.decodeUnknownSync(L8ModelRoiComputedPayload)(raw)
    expect(result.models[0]?.model).toBe('a')
    expect(result.windowMs).toBe(604800000)
  })
})
