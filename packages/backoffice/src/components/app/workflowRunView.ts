import type { SessionEvent } from '../../hooks/admin.ts'

export interface StepView {
  stepId: string
  stepType: string
  startedAt: string
  status: 'running' | 'completed' | 'failed' | 'awaiting'
  durationMs?: number
  error?: string
  clues: Array<{ clueId: string; snapshot: unknown }>
  judgements: Array<{ judgeActor: string; verdict: string }>
}

export interface RunView {
  runId: string
  workflowId: string
  status: 'running' | 'completed' | 'failed'
  durationMs?: number
  error?: string
  steps: StepView[]
}

function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined
}

export function buildRunView(runId: string, events: readonly SessionEvent[]): RunView {
  const stepMap = new Map<string, StepView>()
  let workflowId = ''
  let runStatus: RunView['status'] = 'running'
  let runDurationMs: number | undefined
  let runError: string | undefined

  for (const e of events) {
    const p = asRecord(e.payload)
    switch (e.kind) {
      case 'WorkflowRunStarted':
        workflowId = asString(p['workflowId'])
        break

      case 'WorkflowRunCompleted':
        runStatus = 'completed'
        runDurationMs = asNumber(p['durationMs'])
        break

      case 'WorkflowRunFailed':
        runStatus = 'failed'
        runDurationMs = asNumber(p['durationMs'])
        runError = asString(p['error'])
        break

      case 'WorkflowStepStarted': {
        const stepId = asString(p['stepId'])
        if (stepId) {
          stepMap.set(stepId, {
            clues: [],
            judgements: [],
            startedAt: e.occurredAt,
            status: 'running',
            stepId,
            stepType: asString(p['stepType']),
          })
        }
        break
      }

      case 'WorkflowStepCompleted': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.status = 'completed'
          const ms = asNumber(p['durationMs'])
          if (ms !== undefined) {
            step.durationMs = ms
          }
        }
        break
      }

      case 'WorkflowStepFailed': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.status = 'failed'
          const ms = asNumber(p['durationMs'])
          if (ms !== undefined) {
            step.durationMs = ms
          }
          step.error = asString(p['error'])
        }
        break
      }

      case 'WorkflowStepAwaitingConnectivity': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step && step.status === 'running') {
          step.status = 'awaiting'
        }
        break
      }

      case 'WorkflowClueSurfaced': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.clues.push({ clueId: asString(p['clueId']), snapshot: p['snapshot'] })
        }
        break
      }

      case 'WorkflowJudgementRendered': {
        const stepId = asString(p['stepId'])
        const step = stepMap.get(stepId)
        if (step) {
          step.judgements.push({ judgeActor: asString(p['judgeActor']), verdict: asString(p['verdict']) })
        }
        break
      }
    }
  }

  const run: RunView = { runId, status: runStatus, steps: [...stepMap.values()], workflowId }
  if (runDurationMs !== undefined) {
    run.durationMs = runDurationMs
  }
  if (runError !== undefined) {
    run.error = runError
  }
  return run
}
