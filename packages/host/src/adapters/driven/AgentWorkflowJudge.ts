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
import { WorkflowJudge, type WorkflowJudgeService } from '../../domain/workflowJudge.ts'
import { FacetedAgentLoop } from '../../ports/driven/FacetedAgentLoop.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { WorkItemGateway } from '../../ports/driving/WorkItemGateway.ts'

const JUDGE_MD = `You are a workflow JUDGEMENT actor reviewing evidence from an automated pipeline.
Analyse the provided clue data and render a concise, specific verdict.
Cite concrete facts from the evidence. Flag patterns, anomalies, or action items.
If evidence is absent, say so explicitly rather than speculating.`

// Parses "PAIN:<id>|<severity>|<title>\n<body>" blocks from a verdict.
// The judge emits these when it detects friction worth tracking.
const PAIN_BLOCK_RE = /PAIN:([^|]+)\|([^|]+)\|([^\n]+)\n([\s\S]+?)(?=PAIN:|$)/g

function extractPainBlocks(verdict: string): Array<{ painId: string; severity: string; title: string; body: string }> {
  const results: Array<{ painId: string; severity: string; title: string; body: string }> = []
  let match: RegExpExecArray | null
  PAIN_BLOCK_RE.lastIndex = 0
  while ((match = PAIN_BLOCK_RE.exec(verdict)) !== null) {
    results.push({
      body: match[4]!.trim(),
      painId: match[1]!.trim(),
      severity: match[2]!.trim(),
      title: match[3]!.trim(),
    })
  }
  return results
}

export const AgentWorkflowJudge = {
  layer: Layer.effect(
    WorkflowJudge,
    Effect.gen(function* () {
      const lm = yield* LanguageModel.LanguageModel
      const store = yield* EventStore
      const workItemGateway = yield* WorkItemGateway
      const facetedAgentLoop = yield* FacetedAgentLoop

      const run: WorkflowJudgeService['run'] = ({ actor, correlationId, facet, prompt }) =>
        Effect.gen(function* () {
          // Load clue events for both facet and back-compat paths so the LLM always
          // sees the run's evidence regardless of which execution path is taken.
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

          const enrichedPrompt = `${contextBlock}\n\n## Judgement task\n${prompt}`

          // Facet path: attenuated agent loop with typed brief (Brief<Tool.Any[]>).
          // The brief carries its tool surface by construction — coherent by design.
          if (facet !== undefined) {
            return yield* facetedAgentLoop.run({
              actor,
              brief: facet.brief,
              correlationId,
              prompt: enrichedPrompt,
            })
          }

          // Back-compat path: single generateText + PAIN-block regex extraction.
          const judgePrompt: Parameters<typeof LanguageModel.generateText>[0]['prompt'] = [
            { content: JUDGE_MD, role: 'system' },
            { content: [{ text: enrichedPrompt, type: 'text' }], role: 'user' },
          ]

          const response = yield* LanguageModel.generateText({ prompt: judgePrompt }).pipe(
            Effect.provideService(LanguageModel.LanguageModel, lm),
            Effect.provideService(CurrentCorrelationId, correlationId),
            Effect.orDie, // AiError → defect; JUDGEMENT step fails if LLM unreachable
          )

          const verdict = response.text

          // Auto-file any PAIN blocks the judge embedded in the verdict.
          // Format: PAIN:<id>|<severity>|<title>\n<body>
          // Dedup: skip if a PainItemOpened event with the same painId already exists.
          // Failures are ignored — PAIN filing must not fail the JUDGEMENT step.
          const blocks = extractPainBlocks(verdict)
          if (blocks.length > 0) {
            const openPainEvents = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
            const openPainIds = new Set(
              openPainEvents.flatMap(e => {
                const p = e.payload
                if (typeof p === 'object' && p !== null && 'painId' in p && typeof p.painId === 'string') {
                  return [p.painId]
                }
                return []
              }),
            )
            for (const block of blocks) {
              if (!openPainIds.has(block.painId)) {
                yield* workItemGateway.openPainItem(block).pipe(Effect.ignore)
                openPainIds.add(block.painId)
              }
            }
          }

          return verdict
        })

      return { run }
    }),
  ),
}
