/**
 * P52 acceptance test — TransportError → awaitUrlChange → retry cycle.
 *
 * Flow:
 *   1. Settings has llmBaseUrl = '' → middleware uses DEAD_BOOT_URL for first request.
 *   2. First request → TransportError (ECONNREFUSED on port 1 — immediate failure).
 *   3. Middleware calls conn.setError(DEAD_BOOT_URL) then blocks in conn.awaitUrlChange(DEAD_BOOT_URL).
 *   4. Test calls Settings.patch(stubUrl) which internally calls conn.setUrl(stubUrl) on the
 *      shared LlmConnectivity instance (same LlmConnectivityLayer const in both layers).
 *   5. awaitUrlChange unblocks → retry loop reads new URL from Settings → rewrites request
 *      → stub server responds → success.
 *
 * Key setup:
 *   - Settings file is pre-created with llmBaseUrl:'' so FileBackedSettings does NOT call
 *     conn.setUrl(DEFAULT_SETTINGS.llmBaseUrl) at boot. Without this, the default IP
 *     (non-loopback) may trigger a TCP timeout instead of an instant ECONNREFUSED.
 *   - Both FileBackedSettings and OpenAiCompatLlmProvider are provided with the same
 *     LlmConnectivityLayer const → Effect deduplicates to one shared instance.
 *
 * Real-time delay is unavoidable: the HTTP failure and STM block happen on a real fiber;
 * TestClock does not drive network I/O. Effect.promise with setTimeout is the approved
 * real-time bridge (see .claude/patterns/bridge-zone.md).
 */
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { Effect, Fiber, Layer } from 'effect'
import { LanguageModel } from 'effect/unstable/ai'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { afterAll, beforeAll, expect, it } from '@effect/vitest'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { FileBackedSettings } from '../../src/adapters/driven/FileBackedSettings.ts'
import { OpenAiCompatLlmProvider } from '../../src/adapters/driven/OpenAiCompatLlmProvider.ts'
import { StaticLlmRouter } from '../../src/adapters/driven/StaticLlmRouter.ts'
import { LlmConnectivityLayer } from '../../src/domain/llmConnectivity.ts'
import { Settings } from '../../src/ports/driven/Settings.ts'

const STUB_CONTENT = 'Retry succeeded.'

const makeStubCompletion = () => ({
  choices: [{ finish_reason: 'stop', index: 0, message: { content: STUB_CONTENT, role: 'assistant' } }],
  created: 1_700_000_000,
  id: 'chatcmpl-stub-retry',
  model: 'stub-model',
  object: 'chat.completion',
  usage: { completion_tokens: 3, prompt_tokens: 5, total_tokens: 8 },
})

let stubServer: ReturnType<typeof createServer>
let stubBaseUrl: string
const settingsPath = `/tmp/p52-retry-settings-${Math.random().toString(36).slice(2)}.json`

// Dead URL: connection is immediately refused (no server listening on port 1).
const DEAD_BOOT_URL = 'http://127.0.0.1:1/v1'

// Empty settings so FileBackedSettings does NOT seed the LlmConnectivity URL at boot.
// Without this, DEFAULT_SETTINGS.llmBaseUrl (172.x.x.x) triggers a TCP timeout instead
// of the immediate ECONNREFUSED we need for the retry to be tested predictably.
const EMPTY_SETTINGS = JSON.stringify({
  llmApiKey: '',
  llmBaseUrl: '',
  llmMaxConcurrency: 4,
  llmModel: '',
  sessionMaxTurns: 10,
})

beforeAll(
  () =>
    new Promise<void>(resolve => {
      writeFileSync(settingsPath, EMPTY_SETTINGS)
      stubServer = createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(makeStubCompletion()))
      })
      stubServer.listen(0, '127.0.0.1', () => {
        const addr = stubServer.address() as { port: number }
        stubBaseUrl = `http://127.0.0.1:${addr.port}/v1`
        resolve()
      })
    }),
)

afterAll(
  () =>
    new Promise<void>(resolve => {
      stubServer.close(() => resolve())
    }),
)

it.effect('retries after TransportError once Settings.patch rewrites the URL (P52)', () => {
  // Shared LlmConnectivity: same const → Effect deduplicates to one instance shared between
  // FileBackedSettings (which calls conn.setUrl on patch) and OpenAiCompatLlmProvider
  // (which calls conn.setError + conn.awaitUrlChange on TransportError).
  const sharedLlmConnLayer = LlmConnectivityLayer

  const sharedSettingsLayer = FileBackedSettings.layer(settingsPath).pipe(
    Layer.provide(NodeFileSystem.layer),
    Layer.provide(sharedLlmConnLayer),
  )

  return Effect.gen(function* () {
    // Fork the LLM call. Settings.llmBaseUrl is '' → capturedUrl = DEAD_BOOT_URL →
    // ECONNREFUSED immediately → retry loop calls conn.awaitUrlChange(DEAD_BOOT_URL).
    const llmFiber = yield* Effect.forkChild(LanguageModel.generateText({ prompt: 'Say hello.' }))

    // Real-time pause: let the HTTP request fail and the fiber reach awaitUrlChange.
    // TestClock cannot drive network I/O, so we bridge with a real setTimeout.
    yield* Effect.promise(() => new Promise<void>(r => setTimeout(r, 500)))

    // Patch Settings with the live stub URL → conn.setUrl(stubBaseUrl) fires on the shared
    // LlmConnectivity instance → awaitUrlChange(DEAD_BOOT_URL) sees url ≠ DEAD_BOOT_URL
    // → unblocks. Retry reads stubBaseUrl from settings.get() → rewrites the request URL
    // → stub server responds → success.
    const settingsSvc = yield* Settings
    yield* settingsSvc.patch({ llmBaseUrl: stubBaseUrl })

    const response = yield* Fiber.join(llmFiber)
    expect(response.text).toBe(STUB_CONTENT)
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        OpenAiCompatLlmProvider.layer({ baseUrl: DEAD_BOOT_URL }).pipe(
          Layer.provide(InMemoryEventStore.layer),
          Layer.provide(sharedSettingsLayer),
          Layer.provide(sharedLlmConnLayer),
          Layer.provide(StaticLlmRouter.layer),
        ),
        sharedSettingsLayer,
      ),
    ),
  )
})
