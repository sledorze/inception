#!/usr/bin/env node
/**
 * Outer MCP observability server (3.3).
 * Launches StdioMcpObservabilityAdapter over stdio so Claude can query and
 * replay S1 traces, archive PAIN items, and complete TODO items without
 * touching the running host process.
 *
 * Usage: EVENT_STORE_PATH=data/events.db node --import tsx bin/observe.ts
 *
 * Stdout carries MCP JSON-RPC only. All logs go to stderr.
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Layer, Logger } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { GitContentStore } from '../src/adapters/driven/GitContentStore.ts'
import { SqliteEventStore } from '../src/adapters/driven/SqliteEventStore.ts'
import { EventStoreAdminQuery } from '../src/adapters/driving/EventStoreAdminQuery.ts'
import { EventStoreObservabilityGateway } from '../src/adapters/driving/EventStoreObservabilityGateway.ts'
import { EventStoreWorkItemGateway } from '../src/adapters/driving/EventStoreWorkItemGateway.ts'
import { StdioMcpObservabilityAdapter } from '../src/adapters/driving/StdioMcpObservabilityAdapter.ts'

const __dir = import.meta.dirname
const REPO_ROOT = join(__dir, '..', '..', '..')
const DB_PATH = process.env['EVENT_STORE_PATH'] ?? join(__dir, '..', 'data', 'events.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

const eventStoreLayer = SqliteEventStore.layer(DB_PATH)
const observabilityGatewayLayer = EventStoreObservabilityGateway.layer
const adminQueryLayer = EventStoreAdminQuery.layer({
  painMd: join(REPO_ROOT, 'docs', 'PAIN.md'),
  todoMd: join(REPO_ROOT, 'docs', 'TODO.md'),
})
const contentStoreLayer = GitContentStore.layer(REPO_ROOT)
const fsLayer = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)

const workItemGatewayLayer = EventStoreWorkItemGateway.layer(REPO_ROOT)

const mainLayer = StdioMcpObservabilityAdapter.layer.pipe(
  Layer.provide(workItemGatewayLayer),
  Layer.provide(observabilityGatewayLayer),
  Layer.provide(adminQueryLayer),
  Layer.provide(contentStoreLayer),
  Layer.provide(fsLayer),
  Layer.provide(eventStoreLayer),
  Layer.provide(Logger.layer([Logger.consolePretty({ stderr: true })])),
)

NodeRuntime.runMain()(Layer.launch(mainLayer))
