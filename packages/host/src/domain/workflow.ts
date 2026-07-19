/**
 * Workflow primitive — domain schemas and pure validator (Phase 17, §2.13).
 *
 * Pure domain module — no effects, no imports from other layers.
 *
 * Two representations co-exist:
 *   - Schema types (`WorkflowStepSchema`, `WorkflowSchema`) — JSON-serialisable; used
 *     by Alfred-proposed workflow edits (proposeWorkflowEdit / reviewWorkflowEdits).
 *   - Runtime interfaces (`WorkflowStep`, `Workflow`) — carry `Brief<Tool.Any[]>` in
 *     `facet.brief`; used by code-defined seed workflows and all runtime execution.
 *
 * Enforces three structural invariants at definition time:
 *   1. Step IDs are unique within a workflow.
 *   2. All dependsOn references resolve to a declared step ID.
 *   3. The dependsOn graph is a DAG (no cycles → bounded execution).
 *
 * These checks run in WorkflowValidator before any workflow is saved to the store.
 * An ill-formed workflow cannot be persisted (analogous to L0.2 TLA+ promoter spec).
 */
import { Schema } from 'effect'
import type { Tool } from 'effect/unstable/ai'
import type { Brief } from './brief.ts'
import { BriefRef, ToolName } from './identifiers.ts'

// ─── Step type taxonomy (AUTO / HYBRID / JUDGEMENT) ──────────────────────────

export const StepType = Schema.Literals(['AUTO', 'HYBRID', 'JUDGEMENT'])
export type StepType = typeof StepType.Type

// ─── Trigger spec ─────────────────────────────────────────────────────────────

export const TriggerKind = Schema.Literals(['event', 'cron', 'manual'])
export type TriggerKind = typeof TriggerKind.Type

export const TriggerSpec = Schema.Struct({
  kind: TriggerKind,
  // For 'event' triggers: the EventKind string to subscribe to.
  eventKind: Schema.optional(Schema.String),
  // For 'cron' triggers: cron expression (e.g. "0 0 * * *").
  schedule: Schema.optional(Schema.String),
})
export type TriggerSpec = typeof TriggerSpec.Type

// ─── Schema types (JSON-serialisable — Alfred-proposed workflow edits) ────────

export const WorkflowStepSchema = Schema.Struct({
  clues: Schema.optional(Schema.Array(Schema.String)),
  command: Schema.optional(Schema.String),
  dependsOn: Schema.Array(Schema.String),
  facet: Schema.optional(
    Schema.Struct({
      brief: BriefRef,
      tools: Schema.Array(ToolName),
    }),
  ),
  id: Schema.String,
  judgeActor: Schema.optional(Schema.String),
  name: Schema.String,
  promptTemplate: Schema.optional(Schema.String),
  type: StepType,
})

export const WorkflowSchema = Schema.Struct({
  authoredBy: Schema.String,
  createdAt: Schema.String,
  id: Schema.String,
  name: Schema.String,
  steps: Schema.Array(WorkflowStepSchema),
  trigger: TriggerSpec,
  updatedAt: Schema.String,
  version: Schema.Number,
})

// ─── Runtime interfaces (carry Brief<Tool.Any[]> — code-defined workflows) ───

export interface WorkflowStep {
  readonly id: string
  readonly name: string
  readonly type: StepType
  readonly dependsOn: readonly string[]
  readonly command?: string
  readonly clues?: readonly string[]
  readonly promptTemplate?: string
  readonly judgeActor?: string
  // JUDGEMENT: per-step attenuated capability (Miller facet). When present,
  // the actor runs under this brief and narrowed tool surface for this step only.
  // The brief carries its tools by construction — coherent at definition time.
  readonly facet?: {
    readonly brief: Brief<readonly Tool.Any[]>
  }
}

export interface Workflow {
  readonly id: string
  readonly name: string
  readonly version: number
  readonly trigger: TriggerSpec
  readonly steps: readonly WorkflowStep[]
  readonly authoredBy: string
  readonly createdAt: string
  readonly updatedAt: string
}

// ─── Version snapshot (append-only history) ──────────────────────────────────

export interface WorkflowVersion {
  readonly archivedAt: string
  readonly definition: Workflow
  readonly version: number
  readonly workflowId: string
}

// ─── Fitness vector (§12 MAP-Elites per-variant metrics) ─────────────────────

export const FitnessVector = Schema.Struct({
  costPerRun: Schema.Number,
  georgesAcceptanceRate: Schema.Number,
  latencyMs: Schema.Number,
  successRate: Schema.Number,
})
export type FitnessVector = typeof FitnessVector.Type

// ─── Execution record ─────────────────────────────────────────────────────────

export const WorkflowRunStatus = Schema.Literals(['running', 'completed', 'failed', 'cancelled'])
export type WorkflowRunStatus = typeof WorkflowRunStatus.Type

export const WorkflowRun = Schema.Struct({
  completedAt: Schema.optional(Schema.String),
  fitness: Schema.optional(FitnessVector),
  id: Schema.String,
  startedAt: Schema.String,
  status: WorkflowRunStatus,
  version: Schema.Number,
  workflowId: Schema.String,
})
export type WorkflowRun = typeof WorkflowRun.Type

// ─── Structural minimum for validateWorkflow / topologicalSort ────────────────

// Compatible with both Workflow (runtime) and WorkflowSchema.Type (JSON-decoded).
interface WorkflowLike {
  readonly steps: ReadonlyArray<{ readonly id: string; readonly dependsOn: readonly string[] }>
}

// ─── Pure domain validator ────────────────────────────────────────────────────

/**
 * Returns null if the workflow definition is structurally valid, or a violation
 * string if not. Called by WorkflowStore.save before persisting.
 *
 * Checks (in order):
 *   1. Unique step IDs.
 *   2. All dependsOn references resolve to a declared step ID.
 *   3. No cycles in the dependsOn DAG (DFS-based back-edge detection).
 */
export const validateWorkflow = (workflow: WorkflowLike): string | null => {
  const ids = workflow.steps.map(s => s.id)

  // 1 — unique step IDs
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) {
      return `duplicate step id: '${id}'`
    }
    seen.add(id)
  }

  const idSet = new Set(ids)

  // 2 — valid dependsOn references
  for (const step of workflow.steps) {
    for (const dep of step.dependsOn) {
      if (!idSet.has(dep)) {
        return `step '${step.id}' depends on unknown step '${dep}'`
      }
    }
  }

  // 3 — cycle detection (DFS white/grey/black colouring)
  const WHITE = 0
  const GREY = 1
  const BLACK = 2
  const colour = new Map<string, 0 | 1 | 2>(ids.map(id => [id, WHITE]))

  const visit = (id: string): string | null => {
    colour.set(id, GREY)
    const step = workflow.steps.find(s => s.id === id)
    if (step === undefined) {
      return null
    }
    for (const dep of step.dependsOn) {
      const c = colour.get(dep)
      if (c === GREY) {
        return `cycle detected involving step '${dep}'`
      }
      if (c === WHITE) {
        const cycleErr = visit(dep)
        if (cycleErr !== null) {
          return cycleErr
        }
      }
    }
    colour.set(id, BLACK)
    return null
  }

  for (const id of ids) {
    if (colour.get(id) === WHITE) {
      const err = visit(id)
      if (err !== null) {
        return err
      }
    }
  }

  return null
}

/**
 * Returns step IDs in topological (dependency-first) execution order.
 * Assumes the workflow has already passed validateWorkflow (no cycles).
 * Uses Kahn's BFS algorithm — O(V+E).
 */
export const topologicalSort = (workflow: WorkflowLike): readonly string[] => {
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()

  for (const step of workflow.steps) {
    inDegree.set(step.id, step.dependsOn.length)
    adj.set(step.id, [])
  }

  for (const step of workflow.steps) {
    for (const dep of step.dependsOn) {
      adj.get(dep)!.push(step.id)
    }
  }

  const queue = [...inDegree.entries()].filter(([, d]) => d === 0).map(([id]) => id)
  const sorted: string[] = []

  while (queue.length > 0) {
    const id = queue.shift()!
    sorted.push(id)
    for (const next of adj.get(id) ?? []) {
      const newDegree = (inDegree.get(next) ?? 0) - 1
      inDegree.set(next, newDegree)
      if (newDegree === 0) {
        queue.push(next)
      }
    }
  }

  return sorted
}
