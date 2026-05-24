#!/usr/bin/env node
/**
 * loop-health CLI — run all L1–L7 meta-loop health workflows and report exit
 * code (TODO 17.5).
 *
 * Replaces `scripts/loop-health.sh`. Bootstraps `testAppLayer` (uses
 * WorkflowEngine.layerMemory so the process exits cleanly) and runs all seven
 * loop-health workflows via the WorkflowRunner port.
 *
 * Exit 0 = all workflows completed (apply judgement to HYBRID / JUDGEMENT step
 * output).
 * Exit 1 = one or more workflows failed an AUTO step.
 *
 * Usage: node --import tsx packages/host/bin/loop-health.ts
 */
import { randomUUID } from 'node:crypto'
import { Effect, Layer, Logger, Option } from 'effect'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { testAppLayer } from '../src/runtime/bind.ts'
import { WorkflowRunner } from '../src/ports/driven/WorkflowRunner.ts'
import { WorkflowStore } from '../src/ports/driven/WorkflowStore.ts'

const LOOP_HEALTH_WORKFLOW_IDS = [
  'l1-friction-fix',
  'l2-cycle-hunt',
  'l3-assessment-frame',
  'l4-supervisor-monitor',
  'l5-capability-promotion',
  'l6-session-context',
  'l7-breakdown-strategy',
] as const

const program = Effect.gen(function* () {
  const store = yield* WorkflowStore
  const runner = yield* WorkflowRunner

  let anyFailed = false

  for (const id of LOOP_HEALTH_WORKFLOW_IDS) {
    const maybeWorkflow = yield* store.get(id).pipe(Effect.orDie)
    const workflow = Option.getOrUndefined(maybeWorkflow)
    if (workflow === undefined) {
      yield* Effect.logWarning(`[loop-health] workflow not found: ${id}`)
      continue
    }

    const runId = randomUUID()
    yield* Effect.logInfo(`[loop-health] running ${id} (run ${runId})`)

    const run = yield* runner.run(workflow, runId).pipe(
      Effect.catch(err => {
        return Effect.gen(function* () {
          yield* Effect.logError(`[loop-health] ${id} runner error: ${String(err)}`)
          return { id: runId, status: 'failed' as const, workflowId: id }
        })
      }),
    )

    if (run.status === 'failed') {
      process.stdout.write(`❌ ${id}\n`)
      anyFailed = true
    } else {
      process.stdout.write(`✅ ${id}\n`)
    }
  }

  if (anyFailed) {
    yield* Effect.logError('[loop-health] one or more workflows failed — exit 1')
    process.exitCode = 1
  }
})

const mainLayer = testAppLayer.pipe(Layer.provide(Logger.layer([Logger.consolePretty({ stderr: true })])))

NodeRuntime.runMain()(Effect.provide(program, mainLayer))
