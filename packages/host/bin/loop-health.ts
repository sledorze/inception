#!/usr/bin/env node
/**
 * loop-health CLI — run all L1–L8 meta-loop health workflows and report exit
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
import { Cause, Effect, Layer, Logger, Option } from 'effect'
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
  'l8-coach-improve-coach-workflows',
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

    // runner.run() returns WorkflowRun{status:'failed'} for step failures.
    // Infrastructure defects (store/eventstore failures) escape as defects and are
    // caught here via catchCause so per-workflow reporting is never silently lost.
    const run = yield* runner.run(workflow, runId).pipe(
      Effect.catchCause(cause =>
        Effect.gen(function* () {
          yield* Effect.logError(`[loop-health] ${id} runner defect: ${Cause.pretty(cause)}`)
          return null
        }),
      ),
    )

    if (run === null || run.status === 'failed') {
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
