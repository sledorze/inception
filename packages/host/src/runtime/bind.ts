import { Config, ConfigProvider, Effect, FileSystem, Layer, Logger, Schema } from 'effect'
import { ClusterWorkflowEngine, SingleRunner } from 'effect/unstable/cluster'
import { layerMemory as workflowEngineLayerMemory } from 'effect/unstable/workflow/WorkflowEngine'
import * as SqliteClientLib from '@effect/sql-sqlite-node/SqliteClient'
import * as NodeServices from '@effect/platform-node/NodeServices'
import { SessionError } from '../application/helpers/session.ts'
import { CapabilityAwareToolRegistry } from '../adapters/driven/CapabilityAwareToolRegistry.ts'
import { EffectWorkflowRunner } from '../adapters/driven/EffectWorkflowRunner.ts'
import { FileBackedCapabilityRegistry } from '../adapters/driven/FileBackedCapabilityRegistry.ts'
import { FileBackedHandle } from '../adapters/driven/FileBackedHandle.ts'
import { FileBackedSettings } from '../adapters/driven/FileBackedSettings.ts'
import { InMemoryCapabilityRegistry } from '../adapters/driven/InMemoryCapabilityRegistry.ts'
import { InMemoryDataHandleRegistry } from '../adapters/driven/InMemoryDataHandleRegistry.ts'
import { InMemoryFitnessLedger } from '../adapters/driven/InMemoryFitnessLedger.ts'
import { InMemoryPolicyGate } from '../adapters/driven/InMemoryPolicyGate.ts'
import { InMemoryWorkflowStore } from '../adapters/driven/InMemoryWorkflowStore.ts'
import { InMemoryWorkspaceMount } from '../adapters/driven/InMemoryWorkspaceMount.ts'
import { OpenAiCompatLlmProvider } from '../adapters/driven/OpenAiCompatLlmProvider.ts'
import { OsProcessSandboxExecutor } from '../adapters/driven/OsProcessSandboxExecutor.ts'
import { StaticLlmRouter } from '../adapters/driven/StaticLlmRouter.ts'
import { FileSystemCassetteStore } from '../adapters/driven/FileSystemCassetteStore.ts'
import { RecordReplayLlmProvider } from '../adapters/driven/RecordReplayLlmProvider.ts'
import type { RecordReplayMode } from '../adapters/driven/RecordReplayLlmProvider.ts'
import { AgentWorkflowJudge } from '../adapters/driven/AgentWorkflowJudge.ts'
import { FacetedAgentLoopLive } from './facetedAgentLoopLive.ts'
import { GitContentStore } from '../adapters/driven/GitContentStore.ts'
import { PolicyEnforcedEventStore } from '../adapters/driven/PolicyEnforcedEventStore.ts'
import { SqliteEventStore } from '../adapters/driven/SqliteEventStore.ts'
import { CliUserGateway } from '../adapters/driving/CliUserGateway.ts'
import { EventStoreAdminQuery } from '../adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreWorkItemGateway } from '../adapters/driving/EventStoreWorkItemGateway.ts'
import { GeorgesToolkit, GeorgesToolkitLive } from '../adapters/driving/GeorgesToolkit.ts'
import type { CredentialEntry } from '../adapters/driving/ScryptAuthGateway.ts'
import { ScryptAuthGateway } from '../adapters/driving/ScryptAuthGateway.ts'
import { EventStorePromotionMetrics } from '../adapters/driven/EventStorePromotionMetrics.ts'
import { FileMutationReport } from '../adapters/driven/FileMutationReport.ts'
import { InMemoryHostStepRegistry } from '../adapters/driven/InMemoryHostStepRegistry.ts'
import { NodeGitLog } from '../adapters/driven/NodeGitLog.ts'
import { L1_OPEN_COUNT_KEY, l1OpenCountAutoStep } from '../application/l1OpenCountAutoStep.ts'
import { L2_RECENCY_KEY, l2RecencyAutoStep } from '../application/l2RecencyAutoStep.ts'
import { L3_MUTATION_KEY, l3MutationAutoStep } from '../application/l3MutationAutoStep.ts'
import { L5_PROMOTION_KEY, l5PromotionAutoStep } from '../application/l5PromotionAutoStep.ts'
import { L8_FITNESS_DRIFT_KEY, l8FitnessDriftAutoStep } from '../application/l8FitnessDriftAutoStep.ts'
import { L8_MODEL_CALIBRATION_KEY, l8ModelCalibrationAutoStep } from '../application/l8ModelCalibrationAutoStep.ts'
import { L8_MODEL_ROI_KEY, l8ModelRoiAutoStep } from '../application/l8ModelRoiAutoStep.ts'
import { makeL1FrictionFixWorkflow } from '../domain/l1FrictionFixWorkflow.ts'
import { makeL2CycleHuntWorkflow } from '../domain/l2CycleHuntWorkflow.ts'
import { makeL3AssessmentWorkflow } from '../domain/l3AssessmentWorkflow.ts'
import { makeL4SupervisorMonitorWorkflow } from '../domain/l4SupervisorMonitorWorkflow.ts'
import { makeL5PromotionWorkflow } from '../domain/l5PromotionWorkflow.ts'
import { makeL6SessionContextWorkflow } from '../domain/l6SessionContextWorkflow.ts'
import { makeL7BreakdownStrategyWorkflow } from '../domain/l7BreakdownStrategyWorkflow.ts'
import { makeL8CoachImproveCoachWorkflows } from '../domain/l8CoachImproveCoachWorkflows.ts'
import { makeL8ModelCalibrationWorkflow } from '../domain/l8ModelCalibrationWorkflow.ts'
import { makeL8ModelRoiWorkflow } from '../domain/l8ModelRoiWorkflow.ts'
import { LanguageModel } from 'effect/unstable/ai'
import { LlmConnectivityLayer } from '../domain/llmConnectivity.ts'
import { AdminQuery } from '../ports/driving/AdminQuery.ts'
import { EventStore } from '../ports/driven/EventStore.ts'
import { FitnessLedger } from '../ports/driven/FitnessLedger.ts'
import { GitLog } from '../ports/driven/GitLog.ts'
import { MutationReport } from '../ports/driven/MutationReport.ts'
import { PromotionMetrics } from '../ports/driven/PromotionMetrics.ts'

export { GeorgesToolkit }

// URL-based path resolution avoids node:path imports (P24).
const CASSETTE_DIR = new URL('../../tests/fixtures/llm-cassettes', import.meta.url).pathname
const TOOLS_YAML = new URL('../bootstrap/tools.yaml', import.meta.url).pathname
const AGENT_MD_PATH = new URL('../bootstrap/agent.md', import.meta.url).pathname
const FIXTURE_PATH = new URL('../bootstrap/fixtures/synthetic-001.csv', import.meta.url).pathname
// Capability registry persisted to disk; promoted capabilities survive restarts.
const REGISTRY_PATH = new URL('../../data/capability-registry.json', import.meta.url).pathname
const DATA_DIR = new URL('../../data/', import.meta.url).pathname
const CREDENTIALS_PATH = new URL('../../data/credentials.json', import.meta.url).pathname
const SESSIONS_PATH = new URL('../../data/sessions.json', import.meta.url).pathname
const SETTINGS_PATH = new URL('../../data/settings.json', import.meta.url).pathname
const WORKFLOWS_DB_PATH = new URL('../../data/workflows.db', import.meta.url).pathname

const CredentialEntrySchema = Schema.Struct({
  role: Schema.Literals(['admin', 'enduser']),
  salt: Schema.String,
  scryptHash: Schema.String,
  subject: Schema.String,
  tenantIds: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(['default']))),
})

const eventStoreLayer = Layer.unwrap(
  Effect.gen(function* () {
    const dbPath = yield* Config.string('EVENT_STORE_PATH').pipe(
      Config.withDefault(new URL('../../data/events.db', import.meta.url).pathname),
    )
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(DATA_DIR, { recursive: true }).pipe(Effect.orDie)
    return PolicyEnforcedEventStore.layer.pipe(Layer.provide(SqliteEventStore.layer(dbPath)))
  }),
)

// authGatewayLayer requires EventStore (for dynamic tenantId resolution — P63).
const authGatewayLayer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const raw = yield* fs.readFileString(CREDENTIALS_PATH).pipe(Effect.orElseSucceed(() => '[]'))
    const parsed = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(CredentialEntrySchema)))(
      raw,
    ).pipe(Effect.orElseSucceed(() => [] as readonly CredentialEntry[]))
    return ScryptAuthGateway.fileBackedLayer(parsed, SESSIONS_PATH)
  }),
).pipe(Layer.provide(eventStoreLayer))

// 2.8: seed agent.md into the workspace at boot so Georges can `read-workspace agent.md`
const workspaceMountLayer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const agentMd = yield* fs.readFileString(AGENT_MD_PATH).pipe(
      Effect.mapError(cause => new SessionError({ cause })),
      Effect.orDie,
    )
    return InMemoryWorkspaceMount.layer({ 'agent.md': agentMd })
  }),
)

// Pre-seed the synthetic-001 fixture handle so Georges can call fetch-handle-shape
// without registering data on the User side (real registration lands in 3.2).
const dataHandlesLayer = Layer.unwrap(
  Effect.gen(function* () {
    const handle = yield* FileBackedHandle.create({
      filePath: FIXTURE_PATH,
      id: 'synthetic-001',
      redactedSample: { id: 'int', value: 'string' },
      schema: { columns: ['id', 'value'] },
    })
    return InMemoryDataHandleRegistry.layer([handle])
  }),
)

const BOOTSTRAP_TOOLS = [
  'call-capability',
  'fetch-handle-shape',
  'list-pain-items',
  'list-tools',
  'open-pain-item',
  'propose-capability',
  'read-workspace',
  'request-clarification',
  'run-script',
  'write-workspace',
]

// FileBackedCapabilityRegistry persists promoted capabilities across restarts.
// CapabilityAwareToolRegistry merges YAML seed tools + promoted capabilities.
const capabilityRegistryLayer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(DATA_DIR, { recursive: true }).pipe(Effect.orDie)
    return FileBackedCapabilityRegistry.layer(REGISTRY_PATH)
  }),
)
const toolRegistryLayer = CapabilityAwareToolRegistry.layerFromYamlFile(TOOLS_YAML).pipe(
  Layer.provide(capabilityRegistryLayer),
)

const WORKSPACE_ROOT = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '')
const contentStoreLayer = GitContentStore.layer(WORKSPACE_ROOT)

// InMemoryCapabilityRegistry for tests that don't touch the capability flow.
export const InMemoryCapabilityRegistryLayer = InMemoryCapabilityRegistry.layer

const adminQueryLayer = EventStoreAdminQuery.layer.pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(contentStoreLayer),
)

const workItemGatewayLayer = EventStoreWorkItemGateway.layer(WORKSPACE_ROOT).pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(contentStoreLayer),
)

// toolkitLayer declared after adminQueryLayer + workItemGatewayLayer so both can be provided.
const toolkitLayer = GeorgesToolkitLive.pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(toolRegistryLayer),
  Layer.provide(workspaceMountLayer),
  Layer.provide(dataHandlesLayer),
  Layer.provide(InMemoryPolicyGate.layer(BOOTSTRAP_TOOLS)),
  Layer.provide(capabilityRegistryLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(adminQueryLayer),
  Layer.provide(workItemGatewayLayer),
)

const settingsLayer = FileBackedSettings.layer(SETTINGS_PATH).pipe(Layer.provide(LlmConnectivityLayer))

// OsProcessSandboxExecutor: top-level sandbox for workflow AUTO steps.
// Needs FileSystem + Path + ChildProcessSpawner, all provided by NodeServices.
const sandboxLayer = OsProcessSandboxExecutor.layer

const BOOT_WORKFLOWS = [
  makeL1FrictionFixWorkflow(),
  makeL2CycleHuntWorkflow(),
  makeL3AssessmentWorkflow(),
  makeL4SupervisorMonitorWorkflow(),
  makeL5PromotionWorkflow(),
  makeL6SessionContextWorkflow(),
  makeL7BreakdownStrategyWorkflow(),
  makeL8CoachImproveCoachWorkflows(),
  makeL8ModelCalibrationWorkflow(),
  makeL8ModelRoiWorkflow(),
]
const workflowStoreLayer = InMemoryWorkflowStore.layerWithSeed(BOOT_WORKFLOWS)

// 17.3 slice A: append-only fitness datapoints keyed by workflowId.
// Memory-backed for now; promote to SQLite when rolling-window queries dominate.
const fitnessLedgerLayer = InMemoryFitnessLedger.layer

// ClusterWorkflowEngine + SingleRunner + SQLite: durable cross-restart workflow replay (17.exec.6b).
// SingleRunner wires Sharding + MessageStorage for single-node; SqlMessageStorage persists to workflows.db.
// Intentionally NOT in appLayer.mergeAll — WorkflowEngine is an internal detail of workflowRunnerLayer;
// no other service needs it directly, and exposing it would let callers bypass the WorkflowRunner port contract.
const workflowEngineLayer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(DATA_DIR, { recursive: true }).pipe(Effect.orDie)
    return ClusterWorkflowEngine.layer.pipe(
      Layer.provide(Layer.orDie(SingleRunner.layer({ runnerStorage: 'memory' }))),
      Layer.provide(SqliteClientLib.layer({ filename: WORKFLOWS_DB_PATH })),
    )
  }),
)

// GitLog: read-only host-trusted access to `git log`. Used by meta-loop
// AUTO checks (L2 recency, future L5/…) via the HostStepRegistry. Runs
// against the workspace root so commits authored in any package are
// visible.
const gitLogLayer = NodeGitLog.layer(WORKSPACE_ROOT)

// Stryker JSON report path — matches `scripts/loop-health.sh`.
const MUTATION_REPORT_PATH = new URL('../../../../reports/mutation/mutation.json', import.meta.url).pathname
const mutationReportLayer = FileMutationReport.layer(MUTATION_REPORT_PATH)

// PromotionMetrics: L5 snapshot computed by querying the event store.
const promotionMetricsLayer = EventStorePromotionMetrics.layer.pipe(Layer.provide(eventStoreLayer))

// CassetteStore for record/replay/fake LLM modes — backed by filesystem at CASSETTE_DIR.
const cassetteStoreLayer = FileSystemCassetteStore.layer(CASSETTE_DIR)

// StaticLlmRouter: always returns LLM_MODEL env as the routed model (17.7).
// Swap for a ROI-aware adapter once L8ModelRoiComputed data has accumulated.
const llmRouterLayer = StaticLlmRouter.layer

// LLM_MODE=record|replay|fake → RecordReplayLlmProvider; otherwise → OpenAiCompatLlmProvider (default).
// RecordReplayLlmProvider needs CassetteStore; OpenAiCompatLlmProvider needs EventStore + Settings + LlmRouter.
// Defined here (before hostStepRegistryLayer) so the calibration step can be wired with LanguageModel.
const llmLayer = Layer.unwrap(
  Effect.gen(function* () {
    const mode = yield* Config.string('LLM_MODE').pipe(Config.withDefault(''))
    if (mode === 'record' || mode === 'replay' || mode === 'fake') {
      yield* Effect.logInfo(`LLM mode: ${mode} (cassette dir: ${CASSETTE_DIR})`)
      return RecordReplayLlmProvider.layer({ mode: mode as RecordReplayMode }).pipe(
        // cast: if-branch already narrowed mode to the three RecordReplayMode values
        Layer.provide(cassetteStoreLayer),
        Layer.provide(NodeServices.layer),
      )
    }
    yield* Effect.logInfo('LLM mode: live (base URL resolved from Settings per request)')
    return OpenAiCompatLlmProvider.layer().pipe(
      Layer.provide(eventStoreLayer),
      Layer.provide(settingsLayer),
      Layer.provide(LlmConnectivityLayer),
      Layer.provide(llmRouterLayer),
    )
  }),
)

// HostStepRegistry: meta-loop AUTO steps dispatch here instead of the
// sandbox when their `command` starts with `host:`. Each bound effect
// has its dependencies (GitLog, MutationReport, PromotionMetrics, …)
// provided at registry-build time so the port type stays narrow
// (`Effect<void, HostStepError>`).
const hostStepRegistryLayer = Layer.unwrap(
  Effect.gen(function* () {
    const adminQuery = yield* AdminQuery
    const gitLog = yield* GitLog
    const mutationReport = yield* MutationReport
    const promotionMetrics = yield* PromotionMetrics
    const fitnessLedger = yield* FitnessLedger
    const eventStore = yield* EventStore
    const languageModel = yield* LanguageModel.LanguageModel
    return InMemoryHostStepRegistry.layer({
      [L1_OPEN_COUNT_KEY]: l1OpenCountAutoStep.pipe(Effect.provideService(AdminQuery, adminQuery)),
      [L2_RECENCY_KEY]: l2RecencyAutoStep.pipe(Effect.provideService(GitLog, gitLog)),
      [L3_MUTATION_KEY]: l3MutationAutoStep.pipe(Effect.provideService(MutationReport, mutationReport)),
      [L5_PROMOTION_KEY]: l5PromotionAutoStep.pipe(Effect.provideService(PromotionMetrics, promotionMetrics)),
      [L8_FITNESS_DRIFT_KEY]: l8FitnessDriftAutoStep.pipe(
        Effect.provideService(FitnessLedger, fitnessLedger),
        Effect.provideService(EventStore, eventStore),
      ),
      [L8_MODEL_CALIBRATION_KEY]: l8ModelCalibrationAutoStep.pipe(
        Effect.provideService(LanguageModel.LanguageModel, languageModel),
        Effect.provideService(EventStore, eventStore),
      ),
      [L8_MODEL_ROI_KEY]: l8ModelRoiAutoStep.pipe(Effect.provideService(EventStore, eventStore)),
    })
  }),
).pipe(
  Layer.provide(adminQueryLayer),
  Layer.provide(gitLogLayer),
  Layer.provide(mutationReportLayer),
  Layer.provide(promotionMetricsLayer),
  Layer.provide(fitnessLedgerLayer),
  Layer.provide(eventStoreLayer),
  Layer.provide(llmLayer),
)

// FacetedAgentLoopLive: runtime adapter for per-step attenuated agent loops.
// Needs the same individual ToolkitServices as GeorgesToolkitLive (not the aggregate
// GeorgesToolkit service), plus LanguageModel. PolicyGate is overridden per-call.
const facetedAgentLoopLayer = FacetedAgentLoopLive.pipe(
  Layer.provide(eventStoreLayer),
  Layer.provide(toolRegistryLayer),
  Layer.provide(workspaceMountLayer),
  Layer.provide(dataHandlesLayer),
  Layer.provide(InMemoryPolicyGate.layer(BOOTSTRAP_TOOLS)),
  Layer.provide(capabilityRegistryLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(adminQueryLayer),
  Layer.provide(workItemGatewayLayer),
  Layer.provide(llmLayer),
  Layer.provide(NodeServices.layer),
)

// AgentWorkflowJudge overrides the noop WorkflowJudge default for JUDGEMENT steps.
// Provided to workflowRunnerLayer so the runner captures it at build time and threads it
// into Activity execute — WorkflowEngine fibers do not inherit the outer fullLayer context.
// llmLayer instance is the same const used in hostStepRegistryLayer; Effect deduplicates.
const workflowJudgeOverrideLayer = AgentWorkflowJudge.layer.pipe(
  Layer.provide(llmLayer),
  Layer.provide(eventStoreLayer),
  Layer.provide(workItemGatewayLayer),
  Layer.provide(facetedAgentLoopLayer),
)

const workflowRunnerLayer = EffectWorkflowRunner.layer.pipe(
  Layer.provide(workflowJudgeOverrideLayer),
  Layer.provide(workflowStoreLayer),
  Layer.provide(eventStoreLayer),
  Layer.provide(sandboxLayer),
  Layer.provide(hostStepRegistryLayer),
  Layer.provide(workflowEngineLayer),
  Layer.provide(fitnessLedgerLayer),
)

// WorkflowEngine.layerMemory for integration tests: no sharding daemon fibers that resist
// scope closure. Uses the same WorkflowRunner port — only the engine backing changes.
const workflowRunnerTestLayer = EffectWorkflowRunner.layer.pipe(
  Layer.provide(workflowStoreLayer),
  Layer.provide(eventStoreLayer),
  Layer.provide(sandboxLayer),
  Layer.provide(hostStepRegistryLayer),
  Layer.provide(workflowEngineLayerMemory),
  Layer.provide(fitnessLedgerLayer),
)

export const appLayer = Layer.mergeAll(
  toolkitLayer,
  eventStoreLayer,
  toolRegistryLayer,
  dataHandlesLayer,
  capabilityRegistryLayer,
  adminQueryLayer,
  workItemGatewayLayer,
  contentStoreLayer,
  settingsLayer,
  sandboxLayer,
  workflowStoreLayer,
  workflowRunnerLayer,
  fitnessLedgerLayer,
).pipe(Layer.provide(NodeServices.layer))

// Same as appLayer but WorkflowRunner uses WorkflowEngine.layerMemory instead of
// ClusterWorkflowEngine — safe for @effect/vitest layer() teardown (no daemon fibers).
export const testAppLayer = Layer.mergeAll(
  toolkitLayer,
  eventStoreLayer,
  toolRegistryLayer,
  dataHandlesLayer,
  capabilityRegistryLayer,
  adminQueryLayer,
  workItemGatewayLayer,
  contentStoreLayer,
  settingsLayer,
  sandboxLayer,
  workflowStoreLayer,
  workflowRunnerTestLayer,
  fitnessLedgerLayer,
).pipe(Layer.provide(NodeServices.layer))

// Full runtime layer: toolkit + LLM + User gateway + Auth + AdminQuery (used by main.ts)
// ConfigProvider.layer is provided last so all sub-layers can read env config.
// Layer.provideMerge(NodeServices) here satisfies FileSystem needs from eventStoreLayer
// and exposes FileSystem so main.ts can use it in rt.runPromise.
// workflowJudgeOverrideLayer is embedded in workflowRunnerLayer (via workflowRunnerLayer's
// Layer.provide chain) — no need to merge it here separately.
export const fullLayer = Layer.mergeAll(appLayer, llmLayer, CliUserGateway.layer(), authGatewayLayer).pipe(
  Layer.provideMerge(NodeServices.layer),
  Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv())),
  Layer.provide(Logger.layer([Logger.consolePretty({ stderr: true })])),
)

export type AppServices = Layer.Success<typeof appLayer>
