/**
 * Unit test for application/listLmStudioModels (17.8).
 *
 * Covers the three branches:
 *  1. happy path — fetch returns the OpenAI-shape list, ids are projected
 *  2. unreachable — fetch rejects, service returns empty (never fails)
 *  3. unparseable — fetch returns garbage, service returns empty
 *
 * `fetch` is monkey-patched per-test; restored in afterEach.
 */
import { afterEach, beforeEach, describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { FileBackedSettings } from '../../src/adapters/driven/FileBackedSettings.ts'
import { listLmStudioModels } from '../../src/application/listLmStudioModels.ts'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'

// The Settings adapter writes/reads JSON; for tests we point at an ephemeral path under /tmp.
const settingsLayer = (path: string) => FileBackedSettings.layer(path).pipe(Layer.provide(NodeFileSystem.layer))

const TEST_SETTINGS_PATH = '/tmp/lmstudio-models-test-settings.json'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

beforeEach(async () => {
  // Seed the settings file with a known base URL so the service tries to call it.
  await import('node:fs/promises').then(fs =>
    fs.writeFile(
      TEST_SETTINGS_PATH,
      JSON.stringify({
        llmApiKey: '',
        llmBaseUrl: 'http://lmstudio.test/v1',
        llmMaxConcurrency: 4,
        llmModel: 'unused',
        sessionMaxTurns: 10,
      }),
    ),
  )
})

describe('listLmStudioModels', () => {
  it.effect('returns ids from /v1/models on success', () =>
    Effect.gen(function* () {
      const calls: string[] = []
      globalThis.fetch = ((url: string | URL | Request) => {
        calls.push(
          typeof url === 'string' ? url
          : url instanceof URL ? url.href
          : url.url,
        )
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }), {
            headers: { 'content-type': 'application/json' },
            status: 200,
          }),
        )
      }) as typeof globalThis.fetch
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['model-a', 'model-b'])
      // Settings.llmBaseUrl is 'http://lmstudio.test/v1' — must land on /v1/models exactly once.
      expect(calls).toEqual(['http://lmstudio.test/v1/models'])
    }).pipe(Effect.provide(settingsLayer(TEST_SETTINGS_PATH))),
  )

  it.effect('sends Authorization: Bearer <key> when llmApiKey is set', () => {
    const path = '/tmp/lmstudio-models-test-settings-with-key.json'
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs')
    fs.writeFileSync(
      path,
      JSON.stringify({
        llmApiKey: 'sk-test-token',
        llmBaseUrl: 'http://lmstudio.test/v1',
        llmMaxConcurrency: 4,
        llmModel: 'unused',
        sessionMaxTurns: 10,
      }),
    )
    return Effect.gen(function* () {
      let captured: HeadersInit | undefined
      globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
        captured = init?.headers
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: 'auth-model' }] }), {
            headers: { 'content-type': 'application/json' },
            status: 200,
          }),
        )
      }) as typeof globalThis.fetch
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['auth-model'])
      expect(captured).toEqual({ Authorization: 'Bearer sk-test-token' })
    }).pipe(Effect.provide(settingsLayer(path)))
  })

  it.effect('omits the Authorization header when llmApiKey is empty', () =>
    Effect.gen(function* () {
      let captured: HeadersInit | undefined
      globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
        captured = init?.headers
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: 'x' }] }), {
            headers: { 'content-type': 'application/json' },
            status: 200,
          }),
        )
      }) as typeof globalThis.fetch
      yield* listLmStudioModels()
      // Empty record (no Authorization key) is what the service passes when llmApiKey === ''.
      expect(captured).toEqual({})
    }).pipe(Effect.provide(settingsLayer(TEST_SETTINGS_PATH))),
  )

  it.effect('normalises base URLs without a trailing /v1 (lands on /v1/models)', () => {
    // Use a dedicated path seeded synchronously so the layer reads the right value.
    const path = '/tmp/lmstudio-models-test-settings-no-v1.json'
    // Best-effort sync seed (avoids fighting the layer-build cache from beforeEach).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs')
    fs.writeFileSync(
      path,
      JSON.stringify({
        llmBaseUrl: 'http://lmstudio.test:1235',
        llmMaxConcurrency: 4,
        llmModel: 'unused',
        sessionMaxTurns: 10,
      }),
    )
    return Effect.gen(function* () {
      const calls: string[] = []
      globalThis.fetch = ((url: string | URL | Request) => {
        calls.push(
          typeof url === 'string' ? url
          : url instanceof URL ? url.href
          : url.url,
        )
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: 'model-only' }] }), {
            headers: { 'content-type': 'application/json' },
            status: 200,
          }),
        )
      }) as typeof globalThis.fetch
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['model-only'])
      expect(calls).toEqual(['http://lmstudio.test:1235/v1/models'])
    }).pipe(Effect.provide(settingsLayer(path)))
  })

  it.effect('returns empty when fetch rejects (unreachable LMStudio)', () =>
    Effect.gen(function* () {
      globalThis.fetch = (() => Promise.reject(new Error('ECONNREFUSED'))) as typeof globalThis.fetch
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual([])
    }).pipe(Effect.provide(settingsLayer(TEST_SETTINGS_PATH))),
  )

  it.effect('returns empty when the response body fails schema decode', () =>
    Effect.gen(function* () {
      globalThis.fetch = (() =>
        Promise.resolve(
          new Response(JSON.stringify({ unexpected: 'shape' }), {
            headers: { 'content-type': 'application/json' },
            status: 200,
          }),
        )) as typeof globalThis.fetch
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual([])
    }).pipe(Effect.provide(settingsLayer(TEST_SETTINGS_PATH))),
  )
})
