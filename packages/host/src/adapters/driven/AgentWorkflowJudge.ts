/**
 * Production WorkflowJudge adapter (17.exec.4b).
 *
 * Overrides the noop Context.Reference default in fullLayer.
 * At layer-build time, captures LanguageModel + EventStore so that the
 * run() method has R=never (no Effect context requirements at call time).
 *
 * Evidence pipeline:
 *   1. Query WorkflowClueSurfaced events for the current run's correlationId.
 *   2. Include them in the system context so the LLM has real data to judge.
 *   3. Single LanguageModel.generateText call (no tool loop — judge reads and responds).
 */
import { Effect, Layer, Schema } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import { WorkflowClueSurfacedPayload, EventKind } from '../../domain/events.ts'
import { CurrentCorrelationId } from '../../domain/tracing.ts'
import { WorkflowJudge } from '../../domain/workflowJudge.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'

const JUDGE_MD = `You are a workflow JUDGEMENT actor reviewing evidence from an automated pipeline.
Analyse the provided clue data and render a concise, specific verdict.
Cite concrete facts from the evidence. Flag patterns, anomalies, or action items.
If evidence is absent, say so explicitly rather than speculating.`

export const AgentWorkflowJudge = {
  layer: Layer.effect(
    WorkflowJudge,
    Effect.gen(function* () {
      const lm = yield* LanguageModel.LanguageModel
      const store = yield* EventStore

      return {
        run: ({ actor: _actor, correlationId, prompt }) =>
          Effect.gen(function* () {
            // Load clue events emitted by HYBRID steps in this run.
            const clueEvents = yield* store
              .query({ correlationId, kind: [EventKind.WorkflowClueSurfaced] })
              .pipe(Effect.orDie)

            const clueLines = yield* Effect.all(
              clueEvents.map(e =>
                Schema.decodeUnknownEffect(WorkflowClueSurfacedPayload)(e.payload).pipe(
                  Effect.matchEffect({
                    onFailure: () => Effect.succeed(`raw:${JSON.stringify(e.payload)}`),
                    onSuccess: p =>
                      Effect.succeed(`clue:${p.clueId} step:${p.stepId} snapshot:${JSON.stringify(p.snapshot)}`),
                  }),
                ),
              ),
            )

            const contextBlock =
              clueLines.length > 0 ?
                `## Evidence (WorkflowClueSurfaced events)\n${clueLines.join('\n')}`
              : '## Evidence\n(no clue events for this run — HYBRID steps may not have fired)'

            const userMessage = `${contextBlock}\n\n## Judgement task\n${prompt}`

            const response = yield* LanguageModel.generateText({
              prompt: [
                { content: JUDGE_MD, role: 'system' },
                { content: [{ text: userMessage, type: 'text' }], role: 'user' },
              ] as Parameters<typeof LanguageModel.generateText>[0]['prompt'],
            }).pipe(
              Effect.provideService(LanguageModel.LanguageModel, lm),
              Effect.provideService(CurrentCorrelationId, correlationId),
              Effect.orDie, // AiError → defect; JUDGEMENT step fails if LLM unreachable
            )

            return response.text
          }),
      }
    }),
  ),
}
