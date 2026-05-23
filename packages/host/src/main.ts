// promise-bridge: intentional — top-level await at entry point; rt.runPromise bridges the runtime
/**
 * Application entry point.
 * HTTP routing via Effect HttpRouter (higher-level than raw node:http).
 * SPA fallback via HttpStaticServer (spa:true → page refresh works).
 *
 * Route definitions live under src/routes/, grouped by concern; this file
 * composes them into the running server and owns the runtime bootstrap.
 */
// @effect-diagnostics-next-line nodeBuiltinImport:off
import { createServer } from 'node:http'
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer'
import { Cause, Config, Effect, Layer, ManagedRuntime } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import type * as HttpServerRequest from 'effect/unstable/http/HttpServerRequest'
import * as HttpServerResponse from 'effect/unstable/http/HttpServerResponse'
import { publishToolSnapshot } from './application/publishToolSnapshot.ts'
import { seedDefaultTenant } from './application/seedDefaultTenant.ts'
import { makeSubmitGoal } from './application/submitGoal.ts'
import { UserGateway } from './ports/driving/UserGateway.ts'
import {
  adminListLmStudioModelsRoute,
  adminListWorkflowsRoute,
  adminMetricsRoute,
  adminPainRoute,
  adminTraceRoute,
  adminTriggerWorkflowRoute,
  adminWorkItemRoute,
  adminWorkRoute,
  alfredAnalyzeRoute,
  idleRoute,
  toolRoute,
} from './routes/admin.ts'
import { adminGetAlfredReportRoute, adminListAlfredReportsRoute } from './routes/alfredReports.ts'
import { loginRoute } from './routes/auth.ts'
import { adminContentRefsRoute, adminHandlesRoute, adminWorkspaceRoute } from './routes/data.ts'
import { rejectGoalRoute, submitGoalRoute } from './routes/goals.ts'
import { closedLeakRoute, healthRoute, spaRoute } from './routes/health.ts'
import {
  approveDocumentEditRoute,
  listDocumentEditsRoute,
  listProposalsRoute,
  promoteProposalRoute,
  rejectDocumentEditRoute,
} from './routes/proposals.ts'
import {
  listSessionsRoute,
  sessionDeleteRoute,
  sessionEventsRoute,
  sessionRenameRoute,
  sessionRespondRoute,
  sessionTurnsRoute,
} from './routes/sessions.ts'
import { settingsGetRoute, settingsPatchRoute } from './routes/settings.ts'
import { createTenantRoute, grantTenantRoute, listTenantsRoute, renameTenantRoute } from './routes/tenants.ts'
import {
  agentMdGetRoute,
  agentMdPatchRoute,
  flagExchangeRoute,
  patternsRoute,
  replayExchangeRoute,
} from './routes/working-method.ts'
import { fullLayer, GeorgesToolkit } from './runtime/bind.ts'

// ─── Compose all routes ───────────────────────────────────────────────────────

const allRoutes = Layer.mergeAll(
  healthRoute,
  loginRoute,
  listTenantsRoute,
  createTenantRoute,
  grantTenantRoute,
  renameTenantRoute,
  submitGoalRoute,
  rejectGoalRoute,
  sessionTurnsRoute,
  sessionRespondRoute,
  sessionRenameRoute,
  sessionDeleteRoute,
  listProposalsRoute,
  promoteProposalRoute,
  listDocumentEditsRoute,
  approveDocumentEditRoute,
  rejectDocumentEditRoute,
  idleRoute,
  alfredAnalyzeRoute,
  adminListAlfredReportsRoute,
  adminGetAlfredReportRoute,
  adminListLmStudioModelsRoute,
  adminListWorkflowsRoute,
  adminTriggerWorkflowRoute,
  adminMetricsRoute,
  adminPainRoute,
  adminWorkRoute,
  adminWorkItemRoute,
  adminTraceRoute,
  adminHandlesRoute,
  adminContentRefsRoute,
  adminWorkspaceRoute,
  toolRoute,
  listSessionsRoute,
  sessionEventsRoute,
  flagExchangeRoute,
  patternsRoute,
  agentMdGetRoute,
  agentMdPatchRoute,
  replayExchangeRoute,
  settingsGetRoute,
  settingsPatchRoute,
  closedLeakRoute,
  spaRoute,
)

// ─── Runtime setup ────────────────────────────────────────────────────────────

const rt = ManagedRuntime.make(fullLayer.pipe(Layer.provideMerge(NodeHttpServer.layerHttpServices)))

const PORT = await rt.runPromise(Config.int('PORT').pipe(Config.withDefault(3000)))

// Seed the default tenant (idempotent — same correlationId; no-op on re-run).
rt.runFork(seedDefaultTenant().pipe(Effect.orDie))

// Publish the authoritative tool snapshot for the Monitor to compare against
// its event-fold recomputation (PAIN host-toolsnapshot-publisher-not-wired,
// L3.7). Idempotent on identical snapshots via EventStore content-hash dedup.
rt.runFork(publishToolSnapshot)

// Start the UserGateway listener as a background fiber — processes goals on :3001.
rt.runFork(
  Effect.gen(function* () {
    const gw = yield* UserGateway
    const toolkit = yield* GeorgesToolkit
    yield* gw.listen(submission => makeSubmitGoal(toolkit)(submission).pipe(Effect.asVoid, Effect.orDie))
  }),
)

// Compile routes into an HTTP effect.
// Effect.scoped handles the Scope requirement of Layer.build inside toHttpEffect.
// The app services (AuthGateway, EventStore, etc.) are provided at request time by the runtime.
// The router build effect type is opaque; we must cast. The error channel is unknown here
// because toHttpEffect's inner type is not exported — we handle it immediately via catchCause below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
// @effect-diagnostics-next-line anyUnknownInErrorContext:off
const httpAppRaw = (await rt.runPromise(
  HttpRouter.toHttpEffect(allRoutes).pipe(Effect.scoped) as any, // cast: toHttpEffect return type too narrow for runPromise generic; re-typed below
)) as Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, HttpServerRequest.HttpServerRequest>

// Global error handler: log the full cause to stderr and return a structured JSON 500 body.
// This replaces the previous empty-body 500 that gave users no diagnostic information (P50).
const httpApp: Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest> =
  httpAppRaw.pipe(
    Effect.onError(cause => Effect.logError(Cause.pretty(cause))),
    Effect.catchCause(cause =>
      Effect.succeed(
        HttpServerResponse.jsonUnsafe({ detail: Cause.pretty(cause), error: 'internal_error' }, { status: 500 }),
      ),
    ),
  )

// makeHandler requires a Scope to manage per-request resource cleanup.
// We reuse the ManagedRuntime's root scope so handler lifetimes are bound to the server.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const handler = await (rt.runPromise(NodeHttpServer.makeHandler(httpApp, { scope: rt.scope }) as any) as Promise<
  // cast: makeHandler generic doesn't accept typed httpApp directly; any bridges the Effect AI type gap
  Parameters<typeof createServer>[0]
>)

const server = createServer(handler)
server.listen(PORT, () => {
  process.stdout.write(`host server on :${String(PORT)}\n`)
})

process.on('SIGTERM', () => {
  server.close()
  rt.dispose().catch(() => {
    /* ignore dispose errors on shutdown */
  })
})
