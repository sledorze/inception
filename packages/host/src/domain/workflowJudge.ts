import { Context, Effect } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import type { Brief } from './brief.ts'
import type { CorrelationId } from './ids.ts'

export interface WorkflowJudgeService {
  readonly run: (args: {
    readonly actor: string
    readonly correlationId: CorrelationId
    readonly prompt: string
    readonly facet?: {
      readonly brief: Brief<readonly Tool.Any[]>
    }
  }) => Effect.Effect<string>
}

// Context.Reference — has a default, so yield* WorkflowJudge never adds to R.
// The noop default is used in appLayer / tests. AgentWorkflowJudge.layer overrides
// it in fullLayer, providing a real LLM-backed judge.
export const WorkflowJudge = Context.Reference<WorkflowJudgeService>('@app/host/WorkflowJudge', {
  defaultValue: () => ({ run: () => Effect.succeed('[pending agent run]') }),
})
