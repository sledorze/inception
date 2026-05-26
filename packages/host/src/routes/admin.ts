import { DateTime, Effect, Option, Schema, Stream } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { FetchHttpClient } from 'effect/unstable/http'
import { jsonErr, jsonOk, parseBody, withRole } from '../adapters/driving/http/guards.ts'
import { listLmStudioModels } from '../application/listLmStudioModels.ts'
import { makeRunAlfredAnalysis } from '../application/runAlfredAnalysis.ts'
import { triggerIdleCycle } from '../application/triggerIdleCycle.ts'
import { AlfredAnalyzeBody, EventKind } from '../domain/events.ts'
import { makeSessionId, nextCorrelationId } from '../domain/ids.ts'
import { CurrentCorrelationId, CurrentTenantId } from '../domain/tracing.ts'
import type { AdminQueryError, TodoItemNotFound } from '../ports/driving/AdminQuery.ts'
import { AdminQuery, TodoItemNotFoundTag } from '../ports/driving/AdminQuery.ts'
import { WorkItemGateway } from '../ports/driving/WorkItemGateway.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { WorkflowRunner } from '../ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../ports/driven/WorkflowStore.ts'
import { alfredOverrideLayer } from '../runtime/alfredLayer.ts'
import { GeorgesToolkit } from '../runtime/bind.ts'

// Shorthand for the common admin GET → AdminQuery method → jsonOk pattern (4 routes use it).
const adminGet = (path: `/${string}`, query: Effect.Effect<unknown, AdminQueryError, AdminQuery>) =>
  HttpRouter.add('GET', path, withRole('admin')(query.pipe(Effect.map(jsonOk))))

export const idleRoute = HttpRouter.add(
  'POST',
  '/api/admin/idle',
  withRole('admin')(
    Effect.gen(function* () {
      const result = yield* triggerIdleCycle('idle')
      return jsonOk(result)
    }),
  ),
)

// S5: POST /api/admin/alfred/analyze — stamps AlfredAnalysisRequested, forks daemon, returns immediately.
// The daemon fiber owns the full lifecycle: AlfredAnalysisStarted → tools → AlfredAnalysisCompleted|Failed.
export const alfredAnalyzeRoute = HttpRouter.add(
  'POST',
  '/api/admin/alfred/analyze',
  withRole('admin')(
    Effect.gen(function* () {
      const body = yield* parseBody(AlfredAnalyzeBody)
      const hint = body?.hint
      const analysisId = yield* nextCorrelationId
      const sessionId = `alfred-${analysisId}`
      const store = yield* EventStore
      const tenantId = yield* CurrentTenantId

      yield* store.append({
        actor: 'alfred',
        correlationId: analysisId,
        kind: EventKind.AlfredAnalysisRequested,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { analysisId, ...(hint !== undefined ? { hint } : {}), sessionId },
        schemaV: 1,
        sessionId: makeSessionId(sessionId),
        storyRef: 'S5',
        tenantId,
      })

      // Daemon fiber: gets Alfred's restricted toolkit from alfredOverrideLayer context,
      // then runs the full analysis lifecycle. forkDetach survives the HTTP request fiber.
      const input = { analysisId, sessionId, ...(hint !== undefined ? { hint } : {}) }
      yield* Effect.forkDetach(
        Effect.gen(function* () {
          const alfredToolkit = yield* GeorgesToolkit
          yield* makeRunAlfredAnalysis(alfredToolkit)(input)
        }).pipe(
          // @effect-diagnostics-next-line strictEffectProvide:off
          Effect.provide(alfredOverrideLayer),
          Effect.orDie,
        ),
      )

      return jsonOk({ analysisId, sessionId })
    }),
  ),
)

// S17: GET /api/admin/workflows — list registered workflows.
export const adminListWorkflowsRoute = HttpRouter.add(
  'GET',
  '/api/admin/workflows',
  withRole('admin')(
    Effect.gen(function* () {
      const store = yield* WorkflowStore
      const workflows = yield* store.listAll()
      return jsonOk(workflows)
    }),
  ),
)

// S17: POST /api/admin/workflows/:id/run — emit WorkflowRunRequested, fork runner, return {runId}.
// Mirrors alfredAnalyzeRoute: stamp event synchronously, forkDetach the durable runner.
export const adminTriggerWorkflowRoute = HttpRouter.add(
  'POST',
  '/api/admin/workflows/:id/run',
  withRole('admin')(
    Effect.gen(function* () {
      const { id: workflowId } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
      const store = yield* WorkflowStore
      const maybeWorkflow = yield* store.get(workflowId)
      if (Option.isNone(maybeWorkflow)) {
        return jsonErr(`Workflow '${workflowId}' not found`, 404)
      }
      const workflow = maybeWorkflow.value
      const runId = yield* nextCorrelationId
      const tenantId = yield* CurrentTenantId
      const eventStore = yield* EventStore

      yield* eventStore.append({
        actor: 'host',
        correlationId: runId,
        kind: EventKind.WorkflowRunRequested,
        occurredAt: DateTime.formatIso(yield* DateTime.now),
        payload: { runId, workflowId },
        schemaV: 1,
        sessionId: makeSessionId(runId),
        storyRef: 'S17',
        tenantId,
      })

      const runner = yield* WorkflowRunner
      yield* Effect.forkDetach(
        // Provide runId as CurrentCorrelationId so all events inside the workflow run
        // share the same correlationId, making them queryable by runId.
        runner.run(workflow, runId).pipe(Effect.provideService(CurrentCorrelationId, runId)),
      )

      return jsonOk({ runId })
    }),
  ),
)

export const adminMetricsRoute = adminGet(
  '/api/admin/metrics',
  Effect.flatMap(AdminQuery, q => q.metrics()),
)
export const adminPainRoute = adminGet(
  '/api/admin/pain',
  Effect.flatMap(AdminQuery, q => q.pain()),
)
export const adminListPainTagsRoute = adminGet(
  '/api/admin/pain-tags',
  Effect.flatMap(AdminQuery, q => q.listPainTags()),
)
export const adminListWorkflowRunsRoute = adminGet(
  '/api/admin/workflow-runs',
  Effect.flatMap(AdminQuery, q => q.listWorkflowRuns()),
)

const DefinePainTagBody = Schema.Struct({
  color: Schema.String,
  meaning: Schema.String,
  name: Schema.String,
  tagId: Schema.String,
})

export const adminDefinePainTagRoute = HttpRouter.add(
  'POST',
  '/api/admin/pain-tags',
  withRole('admin')(
    Effect.gen(function* () {
      const body = yield* parseBody(DefinePainTagBody)
      if (body === null) {
        return jsonErr('Missing required fields: tagId, name, color, meaning', 400)
      }
      const gateway = yield* WorkItemGateway
      yield* gateway.definePainTag({
        color: body.color,
        meaning: body.meaning,
        name: body.name,
        tagId: body.tagId,
      })
      return jsonOk({ tagId: body.tagId })
    }),
  ),
)

export const adminWorkRoute = adminGet(
  '/api/admin/work',
  Effect.flatMap(AdminQuery, q => q.work()),
)

// 17.8: Browse the LMStudio model pool — graceful empty list on unreachable.
// FetchHttpClient.layer is provided locally here (not in appLayer) to avoid
// interfering with the LLM provider's own HTTP client wiring.
export const adminListLmStudioModelsRoute = HttpRouter.add(
  'GET',
  '/api/admin/lmstudio/models',
  withRole('admin')(
    listLmStudioModels().pipe(
      // @effect-diagnostics-next-line strictEffectProvide:off
      Effect.provide(FetchHttpClient.layer),
      Effect.map(jsonOk),
    ),
  ),
)

// 17.9: Single TODO detail with markdown body resolved from ContentStore.
export const adminWorkItemRoute = HttpRouter.add(
  'GET',
  '/api/admin/work/:id',
  withRole('admin')(
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String }))
      const q = yield* AdminQuery
      return yield* q.workItem(id).pipe(
        Effect.map(jsonOk),
        Effect.catchTag(TodoItemNotFoundTag, (e: TodoItemNotFound) =>
          Effect.succeed(jsonErr(`TODO not found: ${e.todoId}`, 404)),
        ),
      )
    }),
  ),
)
export const adminTraceRoute = adminGet(
  '/api/admin/trace',
  Effect.flatMap(AdminQuery, q => q.trace({})),
)

export const toolRoute = HttpRouter.add(
  'POST',
  '/api/tools/:toolName',
  withRole('admin')(
    Effect.gen(function* () {
      const { toolName } = yield* HttpRouter.schemaPathParams(Schema.Struct({ toolName: Schema.String }))
      const params = yield* parseBody(Schema.Unknown)
      const toolkit = yield* GeorgesToolkit
      const stream = yield* toolkit.handle(toolName as 'list-tools', params as { role: string })
      const last = yield* Stream.runLast(stream)
      return jsonOk(Option.getOrNull(last))
    }),
  ),
)
