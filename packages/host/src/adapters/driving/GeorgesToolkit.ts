/**
 * Inner MCP driving adapter — Georges' tool surface (Phase 2, §10.1 Q1).
 * Composition root for the tool handlers under `./tools/`: yields each
 * service once, builds shared `checkPolicy` / `emitCorroborator` wrappers,
 * and wires every handler factory into a single `Toolkit`.
 *
 * Sibling handlers under `./tools/` are isolated by the `host-no-cross-tools`
 * dep-cruiser rule (P86 fractal-hex, sub-case c) — shared code lives in
 * `./tools/helpers/`, never imported sibling-to-sibling.
 *
 * Laws: L1.1 (mediation), L1.3 (code-over-data), L1.5 (policy gate — deny by default),
 *       L2.1 (self-description), L2.2 (role-scoped mutability), L2.6 (single promoter per scope).
 */
import { Effect, FileSystem, Path } from 'effect'
import { ChildProcessSpawner } from 'effect/unstable/process/ChildProcessSpawner'
import { Toolkit } from 'effect/unstable/ai'
import { CapabilityRegistry } from '../../ports/driven/CapabilityRegistry.ts'
import { DataHandleRegistry } from '../../ports/driven/DataHandle.ts'
import { EventStore } from '../../ports/driven/EventStore.ts'
import { PolicyGate } from '../../ports/driven/PolicyGate.ts'
import { ToolRegistry } from '../../ports/driven/ToolRegistry.ts'
import { WorkspaceMount } from '../../ports/driven/WorkspaceMount.ts'
import { CallCapabilityTool, makeCallCapabilityHandler } from './tools/callCapability.ts'
import { FetchHandleShapeTool, makeFetchHandleShapeHandler } from './tools/fetchHandleShape.ts'
import { ListToolsTool, makeListToolsHandler } from './tools/listTools.ts'
import { ProposeCapabilityTool, makeProposeCapabilityHandler } from './tools/proposeCapability.ts'
import { ProposeWorkingMethodEditTool, makeProposeWorkingMethodEditHandler } from './tools/proposeWorkingMethodEdit.ts'
import { ReadTracesTool, makeReadTracesHandler } from './tools/readTraces.ts'
import { ReadWorkspaceTool, makeReadWorkspaceHandler } from './tools/readWorkspace.ts'
import { RequestClarificationTool, makeRequestClarificationHandler } from './tools/requestClarification.ts'
import { RunScriptTool, makeRunScriptHandler } from './tools/runScript.ts'
import { WriteWorkspaceTool, makeWriteWorkspaceHandler } from './tools/writeWorkspace.ts'
import { makeCheckPolicy } from './tools/helpers/checkPolicy.ts'
import { makeEmitCorroborator } from './tools/helpers/emitCorroborator.ts'

export {
  CallCapabilityTool,
  FetchHandleShapeTool,
  ListToolsTool,
  ProposeCapabilityTool,
  ProposeWorkingMethodEditTool,
  ReadTracesTool,
  ReadWorkspaceTool,
  RequestClarificationTool,
  RunScriptTool,
  WriteWorkspaceTool,
}

export const GeorgesToolkit = Toolkit.make(
  CallCapabilityTool,
  FetchHandleShapeTool,
  ListToolsTool,
  ProposeCapabilityTool,
  ProposeWorkingMethodEditTool,
  ReadTracesTool,
  ReadWorkspaceTool,
  RequestClarificationTool,
  RunScriptTool,
  WriteWorkspaceTool,
)

export const GeorgesToolkitLive = GeorgesToolkit.toLayer(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const store = yield* EventStore
    const workspace = yield* WorkspaceMount
    const handleRegistry = yield* DataHandleRegistry
    const capabilityRegistry = yield* CapabilityRegistry
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner

    // L1.5: first gate on every tool call — deny by default if no active policy.
    // Captured at layer build time; Alfred gets a restricted gate by rebuilding the toolkit
    // layer with InMemoryPolicyGate.layer(restricted) in alfredLayer.ts (see §5c plan).
    const policyGate = yield* PolicyGate
    const checkPolicy = makeCheckPolicy(policyGate)
    const emitCorroborator = makeEmitCorroborator(store)

    const deps = {
      capabilityRegistry,
      checkPolicy,
      emitCorroborator,
      fs,
      handleRegistry,
      path,
      registry,
      spawner,
      store,
      workspace,
    } as const

    return GeorgesToolkit.of({
      'call-capability': makeCallCapabilityHandler(deps),
      'fetch-handle-shape': makeFetchHandleShapeHandler(deps),
      'list-tools': makeListToolsHandler(deps),
      'propose-capability': makeProposeCapabilityHandler(deps),
      'propose-working-method-edit': makeProposeWorkingMethodEditHandler(deps),
      'read-traces': makeReadTracesHandler(deps),
      'read-workspace': makeReadWorkspaceHandler(deps),
      'request-clarification': makeRequestClarificationHandler(deps),
      'run-script': makeRunScriptHandler(deps),
      'write-workspace': makeWriteWorkspaceHandler(deps),
    })
  }),
)
