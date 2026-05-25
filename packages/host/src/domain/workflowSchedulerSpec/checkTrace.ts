/**
 * Workflow-scheduler spec — trace driver.
 *
 * Threads an event sequence through the per-event transitions and collects
 * every violation. Pure leaf.
 */
import { EventKind } from '../events.ts'
import type { Workflow } from '../workflow.ts'
import { initialState, type RelevantEvent, type Violation } from './state.ts'
import {
  applyRunCancelled,
  applyRunCompleted,
  applyRunFailed,
  applyRunStarted,
  applyStepStarted,
  applyStepTerminal,
  type Result,
} from './transitions.ts'

const WORKFLOW_EVENT_KINDS: ReadonlySet<string> = new Set([
  EventKind.WorkflowRunStarted,
  EventKind.WorkflowRunCompleted,
  EventKind.WorkflowRunFailed,
  EventKind.WorkflowRunCancelled,
  EventKind.WorkflowStepStarted,
  EventKind.WorkflowStepCompleted,
  EventKind.WorkflowStepFailed,
])

export const isWorkflowSchedulerEvent = (kind: string): boolean => WORKFLOW_EVENT_KINDS.has(kind)

/**
 * Drive a sequence of workflow events through the spec's transition relation
 * and return every observed divergence. A conforming trace returns `[]`.
 *
 * Events must be pre-filtered to a single run; the caller is responsible for
 * grouping by runId.
 */
export const checkTrace = (workflow: Workflow, events: readonly RelevantEvent[]): readonly Violation[] => {
  const violations: Violation[] = []
  let state = initialState(workflow)

  for (const event of events) {
    if (!isWorkflowSchedulerEvent(event.kind)) {
      continue
    }
    let result: Result
    switch (event.kind) {
      case EventKind.WorkflowRunStarted:
        result = applyRunStarted(state, event)
        break
      case EventKind.WorkflowStepStarted:
        result = applyStepStarted(workflow, state, event)
        break
      case EventKind.WorkflowStepCompleted:
        result = applyStepTerminal(state, event, 'completed')
        break
      case EventKind.WorkflowStepFailed:
        result = applyStepTerminal(state, event, 'failed')
        break
      case EventKind.WorkflowRunCompleted:
        result = applyRunCompleted(state, event)
        break
      case EventKind.WorkflowRunFailed:
        result = applyRunFailed(state, event)
        break
      case EventKind.WorkflowRunCancelled:
        result = applyRunCancelled(state, event)
        break
      default:
        continue
    }
    if (result.violation !== null) {
      violations.push(result.violation)
    }
    state = result.state
  }

  return violations
}
