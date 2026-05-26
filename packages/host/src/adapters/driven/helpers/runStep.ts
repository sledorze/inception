/**
 * Shared per-type workflow step executor (Phase 17.exec.2 + 17.exec.4).
 *
 * Both InMemoryWorkflowRunner and EffectWorkflowRunner delegate here so
 * the dispatch logic lives in exactly one place.
 *
 * Step-type mapping:
 *   AUTO      → SandboxExecutor.run(step.command!, limits); fail on non-zero exit.
 *   HYBRID    → emit WorkflowClueSurfaced events (fire-and-continue; no deferred wait).
 *   JUDGEMENT → emit WorkflowJudgementRendered (agent loop wired in 17.exec.4b once
 *               workflowJudgeOverrideLayer is threaded through the composition root).
 */
import { DateTime, Effect, Schema } from 'effect'
import type { WorkflowStep } from '../../../domain/workflow.ts'
import { EventKind, WorkflowClueSurfacedPayload, WorkflowJudgementRenderedPayload } from '../../../domain/events.ts'
import type { CorrelationId } from '../../../domain/ids.ts'
import { makeSessionId } from '../../../domain/ids.ts'
import { CurrentSessionId, CurrentTenantId } from '../../../domain/tracing.ts'
import { WorkflowJudge } from '../../../domain/workflowJudge.ts'
import { EventStore } from '../../../ports/driven/EventStore.ts'
import { HostStepKeyPrefix, HostStepRegistry, type HostStepError } from '../../../ports/driven/HostStepRegistry.ts'
import type { SandboxError } from '../../../ports/driven/SandboxExecutor.ts'
import { SandboxExecutor } from '../../../ports/driven/SandboxExecutor.ts'

// ─── Error ────────────────────────────────────────────────────────────────────

const RunStepErrorTag = '@app/host/RunStepError' as const
export class RunStepError extends Schema.TaggedErrorClass<RunStepError>()(RunStepErrorTag, {
  detail: Schema.String,
  stepId: Schema.String,
  stepType: Schema.String,
}) {}

// ─── Context ──────────────────────────────────────────────────────────────────

export interface RunStepCtx {
  readonly correlationId: CorrelationId
  readonly runId: string
  readonly workflowId: string
}

const STORY_REF = 'S17'

// ─── Dispatcher ───────────────────────────────────────────────────────────────

export const runStep = (
  step: WorkflowStep,
  ctx: RunStepCtx,
): Effect.Effect<
  void,
  RunStepError | SandboxError | HostStepError,
  SandboxExecutor | EventStore | HostStepRegistry
> => {
  switch (step.type) {
    case 'AUTO':
      return runAutoStep(step, ctx)
    case 'HYBRID':
      return runHybridStep(step, ctx)
    case 'JUDGEMENT':
      return runJudgementStep(step, ctx)
  }
}

// ─── Per-type implementations ─────────────────────────────────────────────────

const runAutoStep = (
  step: WorkflowStep,
  _ctx: RunStepCtx,
): Effect.Effect<void, RunStepError | SandboxError | HostStepError, SandboxExecutor | HostStepRegistry> =>
  Effect.gen(function* () {
    if (step.command === undefined) {
      return
    }
    // Host-trusted dispatch: meta-loop AUTO checks (L2, L5, …) carry a
    // `host:<key>` command that the registry resolves to a typed Effect.
    // Bypasses the sandbox; capability granted only for keys explicitly
    // registered in `bind.ts`.
    if (step.command.startsWith(HostStepKeyPrefix)) {
      const registry = yield* HostStepRegistry
      const effect = registry.resolve(step.command)
      if (effect === undefined) {
        return yield* new RunStepError({
          detail: `unknown host-step key '${step.command}'`,
          stepId: step.id,
          stepType: step.type,
        })
      }
      return yield* effect
    }
    const exec = yield* SandboxExecutor
    const result = yield* exec.run(step.command, { cpuMs: 30_000, memoryMb: 512, wallMs: 60_000 })
    if (result.exitCode !== 0) {
      return yield* new RunStepError({ detail: `exit ${result.exitCode}`, stepId: step.id, stepType: step.type })
    }
  })

const runHybridStep = (step: WorkflowStep, ctx: RunStepCtx): Effect.Effect<void, never, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const tenantId = yield* CurrentTenantId
    const sessionId = makeSessionId(ctx.runId)
    const now = DateTime.formatIso(yield* DateTime.now)
    const clues = step.clues ?? []

    // Pre-compute prior surface count per clue from EventStore so snapshots
    // carry structured context for the JUDGEMENT step's agent (17.exec.4c).
    const priorEvents = yield* store.query({ kind: [EventKind.WorkflowClueSurfaced] }).pipe(Effect.orDie)

    for (const clueId of clues) {
      const priorSurfaceCount = priorEvents.filter(e => {
        const p = e.payload as { clueId?: string; workflowId?: string }
        return p.clueId === clueId && p.workflowId === ctx.workflowId
      }).length

      const payload = {
        clueId,
        runId: ctx.runId,
        snapshot: {
          evaluatedAt: now,
          priorSurfaceCount,
          stepId: step.id,
          workflowId: ctx.workflowId,
        },
        stepId: step.id,
        workflowId: ctx.workflowId,
      }
      yield* Schema.decodeUnknownEffect(WorkflowClueSurfacedPayload)(payload).pipe(Effect.orDie)
      yield* store
        .append({
          actor: 'host',
          correlationId: ctx.correlationId,
          kind: EventKind.WorkflowClueSurfaced,
          occurredAt: now,
          payload,
          schemaV: 1,
          sessionId,
          storyRef: STORY_REF,
          tenantId,
        })
        .pipe(Effect.orDie)
    }
  })

// WorkflowJudge is a Context.Reference with a noop default, so R stays EventStore.
// In fullLayer, AgentWorkflowJudge.layer overrides the default with a real LLM call.
const runJudgementStep = (step: WorkflowStep, ctx: RunStepCtx): Effect.Effect<void, never, EventStore> =>
  Effect.gen(function* () {
    const store = yield* EventStore
    const judge = yield* WorkflowJudge
    const tenantId = yield* CurrentTenantId
    const sessionId = makeSessionId(ctx.runId)

    const verdict = yield* Effect.provideService(
      judge.run({
        actor: step.judgeActor ?? 'claude',
        correlationId: ctx.correlationId,
        prompt: step.promptTemplate ?? '',
        ...(step.facet !== undefined ? { facet: step.facet } : {}),
      }),
      CurrentSessionId,
      sessionId,
    )

    const payload = {
      judgeActor: step.judgeActor ?? 'claude',
      runId: ctx.runId,
      stepId: step.id,
      verdict,
      workflowId: ctx.workflowId,
    }
    yield* Schema.decodeUnknownEffect(WorkflowJudgementRenderedPayload)(payload).pipe(Effect.orDie)
    yield* store
      .append({
        actor: 'host',
        correlationId: ctx.correlationId,
        kind: EventKind.WorkflowJudgementRendered,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload,
        schemaV: 1,
        sessionId,
        storyRef: STORY_REF,
        tenantId,
      })
      .pipe(Effect.orDie)
  })
