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
