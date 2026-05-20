/**
 * P76 acceptance test — goal failure must not expose stack-trace paths in event payload.
 *
 * When makeSubmitGoal fails (e.g. ToolParameterValidationError exhausts retries),
 * the GoalFailed event's `detail` field currently contains Cause.pretty() output
 * which includes node_modules file paths and Effect internal type names like
 * "effect/ai/AiError/AiError". These are leaked verbatim in the HTTP 500 response
 * body because the /api/goals route does not catch the makeSubmitGoal failure.
 *
 * Two bugs (same root cause — unhandled goal failure at route boundary):
 *   (a) GoalFailed event payload contains raw stack trace (node_modules paths).
 *   (b) HTTP /api/goals returns 500 {"error":"internal_error","detail":"<stack>"} —
 *       exposes implementation details; caller can't distinguish goal failure from
 *       server bug; GoalFailed event's correlationId is not surfaced.
 *
 * Fix target: submitGoalRoute should catch makeSubmitGoal failures via Effect.catchAll,
 * query the GoalFailed event, and return a clean {"error":"goal_failed","correlationId"}
 * 422 response. GoalFailed payload detail should use the error message only (no stack).
 *
 * Stub: same "no recovery" pattern as P54 but with a second bad call instead of a text
 * answer, so generateWithRecovery exhausts retries and propagates the AiError.
 */
import { Effect, Exit, Layer } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { expect, layer } from '@effect/vitest'
import { GeorgesToolkit } from '../../src/adapters/driving/GeorgesToolkit.ts'
import { makeSubmitGoal } from '../../src/application/submitGoal.ts'
import { EventKind } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'
import { makeToolkitComponents } from '../helpers/toolkitLayer.ts'
import { makeLlmStubLayer } from '../helpers/fakeOpenAiStub.ts'

// Round 1: bad tool call (missing `role`).
const BAD_TOOL_CALL = JSON.stringify({
  choices: [
    {
      finish_reason: 'tool_calls',
      index: 0,
      message: {
        content: null,
        role: 'assistant',
        tool_calls: [{ function: { arguments: '{}', name: 'list-tools' }, id: 'call_p76', type: 'function' }],
      },
    },
  ],
  created: 0,
  id: 'stub-p76',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 60, total_tokens: 65 },
})

// Round 2 (recovery attempt): same bad call again — no self-correction.
// generateWithRecovery exhausts retries and propagates the AiError.
const BAD_TOOL_CALL_2 = JSON.stringify({
  choices: [
    {
      finish_reason: 'tool_calls',
      index: 0,
      message: {
        content: null,
        role: 'assistant',
        tool_calls: [{ function: { arguments: '{}', name: 'list-tools' }, id: 'call_p76b', type: 'function' }],
      },
    },
  ],
  created: 0,
  id: 'stub-p76b',
  model: 'stub',
  object: 'chat.completion',
  usage: { completion_tokens: 5, prompt_tokens: 80, total_tokens: 85 },
})

const llmLayer = makeLlmStubLayer([
  { body: BAD_TOOL_CALL, status: 200 },
  { body: BAD_TOOL_CALL_2, status: 200 },
  { body: BAD_TOOL_CALL_2, status: 200 },
  { body: BAD_TOOL_CALL_2, status: 200 },
])

const { handleRegLayer, registryLayer, storeLayer, toolkitLayer } = makeToolkitComponents([], {})

const TestLayer = Layer.mergeAll(
  toolkitLayer,
  storeLayer,
  handleRegLayer,
  registryLayer,
  NodeFileSystem.layer,
  llmLayer,
)

layer(TestLayer)('P76 — goal failure response', it => {
  it.effect('GoalFailed event is emitted when all recovery rounds fail', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const store = yield* EventStore

      const exit = yield* Effect.exit(
        makeSubmitGoal(toolkit)({ goal: 'compute fibonnaci of 113', handleId: 'none', sessionId: 'test-p76' }),
      )

      expect(Exit.isFailure(exit)).toBe(true)

      const events = yield* store.query({})
      const failedEvent = events.find(e => e.kind === EventKind.GoalFailed)
      expect(failedEvent, 'GoalFailed must be emitted when agent loop exhausts retries').toBeDefined()
    }),
  )

  // RED: GoalFailed event detail currently contains Cause.pretty() output with
  // node_modules file paths. After the fix this assertion must pass (no path leakage).
  it.effect.fails('P76 RED — GoalFailed detail must not contain node_modules paths', () =>
    Effect.gen(function* () {
      const toolkit = yield* GeorgesToolkit
      const store = yield* EventStore

      yield* Effect.exit(
        makeSubmitGoal(toolkit)({ goal: 'compute fibonnaci of 113', handleId: 'none', sessionId: 'test-p76-b' }),
      )

      const events = yield* store.query({})
      const failedEvent = events.find(e => e.kind === EventKind.GoalFailed)
      const detail = (failedEvent?.payload as { detail?: string } | undefined)?.detail ?? ''

      // RED: Cause.pretty() includes stack frames like:
      //   "at params (.../node_modules/.pnpm/effect@.../AiError.ts:1509:16)"
      // After fix: detail should contain only the error message, no file paths.
      expect(detail).not.toContain('node_modules')
    }),
  )
})
