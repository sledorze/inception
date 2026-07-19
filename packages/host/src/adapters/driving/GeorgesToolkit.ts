/**
 * Inner MCP driving adapter — Georges' tool surface (Phase 2, §10.1 Q1).
 * Each handler under `./tools/` is an `Effect.fn` that yields the services
 * it needs from context — no factory deps, no manual dependency record.
 * The composer captures the layer's context once and provides it to each
 * handler so the toolkit's `R = never` constraint is satisfied without
 * having to enumerate dependencies per tool.
 *
 * Sibling handlers under `./tools/` are isolated by the `host-no-cross-tools`
 * dep-cruiser rule (P86 fractal-hex, sub-case c) — shared code lives in
 * `./tools/helpers/`, never imported sibling-to-sibling.
 *
 * Laws: L1.1 (mediation), L1.3 (code-over-data), L1.5 (policy gate — deny by default),
 *       L2.1 (self-description), L2.2 (role-scoped mutability), L2.6 (single promoter per scope).
 */
import type { Context } from 'effect'
import { Effect, type FileSystem, type Path } from 'effect'
import type { ChildProcessSpawner } from 'effect/unstable/process/ChildProcessSpawner'
import { Toolkit } from 'effect/unstable/ai'
import type { CapabilityRegistry } from '../../ports/driven/CapabilityRegistry.ts'
import type { ContentStore } from '../../ports/driven/ContentStore.ts'
import type { DataHandleRegistry } from '../../ports/driven/DataHandle.ts'
import type { EventStore } from '../../ports/driven/EventStore.ts'
import type { PolicyGate } from '../../ports/driven/PolicyGate.ts'
import type { ToolRegistry } from '../../ports/driven/ToolRegistry.ts'
import type { WorkspaceMount } from '../../ports/driven/WorkspaceMount.ts'
import type { AdminQuery } from '../../ports/driving/AdminQuery.ts'
import type { WorkItemGateway } from '../../ports/driving/WorkItemGateway.ts'
import { CallCapabilityTool, callCapabilityHandler } from './tools/callCapability.ts'
import { DefinePainTagTool, definePainTagHandler } from './tools/definePainTag.ts'
import { FetchHandleShapeTool, fetchHandleShapeHandler } from './tools/fetchHandleShape.ts'
import { GenerateReportTool, generateReportHandler } from './tools/generateReport.ts'
import { ListPainItemsTool, listPainItemsHandler } from './tools/listPainItems.ts'
import { ListPainTagsTool, listPainTagsHandler } from './tools/listPainTags.ts'
import { ListToolsTool, listToolsHandler } from './tools/listTools.ts'
import { OpenPainItemTool, openPainItemHandler } from './tools/openPainItem.ts'
import { ProposeCapabilityTool, proposeCapabilityHandler } from './tools/proposeCapability.ts'
import { ProposeWorkingMethodEditTool, proposeWorkingMethodEditHandler } from './tools/proposeWorkingMethodEdit.ts'
import { ReadTracesTool, readTracesHandler } from './tools/readTraces.ts'
import { ReadWorkspaceTool, readWorkspaceHandler } from './tools/readWorkspace.ts'
import { RequestClarificationTool, requestClarificationHandler } from './tools/requestClarification.ts'
import { RunScriptTool, runScriptHandler } from './tools/runScript.ts'
import { TagPainItemTool, tagPainItemHandler } from './tools/tagPainItem.ts'
import { WriteWorkspaceTool, writeWorkspaceHandler } from './tools/writeWorkspace.ts'

export {
  CallCapabilityTool,
  DefinePainTagTool,
  FetchHandleShapeTool,
  GenerateReportTool,
  ListPainItemsTool,
  ListPainTagsTool,
  ListToolsTool,
  OpenPainItemTool,
  ProposeCapabilityTool,
  ProposeWorkingMethodEditTool,
  ReadTracesTool,
  ReadWorkspaceTool,
  RequestClarificationTool,
  RunScriptTool,
  TagPainItemTool,
  WriteWorkspaceTool,
}

export const GeorgesToolkit = Toolkit.make(
  CallCapabilityTool,
  DefinePainTagTool,
  FetchHandleShapeTool,
  GenerateReportTool,
  ListPainItemsTool,
  ListPainTagsTool,
  ListToolsTool,
  OpenPainItemTool,
  ProposeCapabilityTool,
  ProposeWorkingMethodEditTool,
  ReadTracesTool,
  ReadWorkspaceTool,
  RequestClarificationTool,
  RunScriptTool,
  TagPainItemTool,
  WriteWorkspaceTool,
)

// Union of every service yielded by any handler. Exported for use by
// FacetedAgentLoopLive (runtime composition root) to build attenuated toolkits.
export type ToolkitServices =
  | AdminQuery
  | CapabilityRegistry
  | ContentStore
  | DataHandleRegistry
  | EventStore
  | PolicyGate
  | ToolRegistry
  | WorkItemGateway
  | WorkspaceMount
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner

// Builds a toolkit where every handler's R is eliminated by providing ctx.
// Exported for FacetedAgentLoopLive so it can build per-step attenuated toolkits
// by overriding PolicyGate in the captured context (Context.add → narrowedCtx).
export const buildToolkitFromCtx = (ctx: Context.Context<ToolkitServices>) => {
  const wrap =
    <Args extends readonly unknown[], A, E>(h: (...args: Args) => Effect.Effect<A, E, ToolkitServices>) =>
    (...args: Args): Effect.Effect<A, E, never> =>
      h(...args).pipe(Effect.provide(ctx))

  return GeorgesToolkit.of({
    'call-capability': wrap(callCapabilityHandler),
    'define-pain-tag': wrap(definePainTagHandler),
    'fetch-handle-shape': wrap(fetchHandleShapeHandler),
    'generate-report': wrap(generateReportHandler),
    'list-pain-items': wrap(listPainItemsHandler),
    'list-pain-tags': wrap(listPainTagsHandler),
    'list-tools': wrap(listToolsHandler),
    'open-pain-item': wrap(openPainItemHandler),
    'propose-capability': wrap(proposeCapabilityHandler),
    'propose-working-method-edit': wrap(proposeWorkingMethodEditHandler),
    'read-traces': wrap(readTracesHandler),
    'read-workspace': wrap(readWorkspaceHandler),
    'request-clarification': wrap(requestClarificationHandler),
    'run-script': wrap(runScriptHandler),
    'tag-pain-item': wrap(tagPainItemHandler),
    'write-workspace': wrap(writeWorkspaceHandler),
  })
}

export const GeorgesToolkitLive = GeorgesToolkit.toLayer(
  Effect.gen(function* () {
    const ctx = yield* Effect.context<ToolkitServices>()
    return buildToolkitFromCtx(ctx)
  }),
)

// Raw handlers indexed by tool name (R = ToolkitServices subset per handler).
// FacetedAgentLoopLive uses this to build per-brief subset toolkits: it wraps
// each entry with Effect.provide(narrowedCtx) to eliminate R before passing to
// Toolkit.make(...brief.tools).of({...}).
export const RAW_HANDLERS = {
  'call-capability': callCapabilityHandler,
  'define-pain-tag': definePainTagHandler,
  'fetch-handle-shape': fetchHandleShapeHandler,
  'generate-report': generateReportHandler,
  'list-pain-items': listPainItemsHandler,
  'list-pain-tags': listPainTagsHandler,
  'list-tools': listToolsHandler,
  'open-pain-item': openPainItemHandler,
  'propose-capability': proposeCapabilityHandler,
  'propose-working-method-edit': proposeWorkingMethodEditHandler,
  'read-traces': readTracesHandler,
  'read-workspace': readWorkspaceHandler,
  'request-clarification': requestClarificationHandler,
  'run-script': runScriptHandler,
  'tag-pain-item': tagPainItemHandler,
  'write-workspace': writeWorkspaceHandler,
} as const
