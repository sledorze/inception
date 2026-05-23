/**
 * Unit tests for application/listLmStudioModels (17.8).
 *
 * The service uses HttpClient (effect/unstable/http). FetchHttpClient.Fetch is a
 * Context.Reference whose default reads `globalThis.fetch` once and caches it for
 * the fiber — so we provide an explicit per-test Fetch via Effect.provideService
 * instead of monkey-patching the global. That makes test isolation deterministic.
 */
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer } from 'effect'
import { FetchHttpClient } from 'effect/unstable/http'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { FileBackedSettings } from '../../src/adapters/driven/FileBackedSettings.ts'
import { listLmStudioModels } from '../../src/application/listLmStudioModels.ts'

const settingsLayerFor = (path: string) =>
  Layer.mergeAll(FileBackedSettings.layer(path), FetchHttpClient.layer).pipe(Layer.provide(NodeFileSystem.layer))

const writeSettings = (path: string, body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('node:fs') as typeof import('node:fs')).writeFileSync(path, JSON.stringify(body))

const okResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' }, status: 200 })

interface Captured {
  url?: string
  headers?: HeadersInit
}

const makeFetch = (response: () => Response | Promise<Response>, sink: Captured): typeof globalThis.fetch =>
  ((url: string | URL | Request, init?: RequestInit) => {
    sink.url =
      typeof url === 'string' ? url
      : url instanceof URL ? url.href
      : url.url
    sink.headers = init?.headers
    return Promise.resolve(response())
  }) as typeof globalThis.fetch

describe('listLmStudioModels', () => {
  it.effect('returns ids from /v1/models on success', () => {
    const path = '/tmp/lms-models-success.json'
    writeSettings(path, {
      llmApiKey: '',
      llmBaseUrl: 'http://lmstudio.test/v1',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const captured: Captured = {}
    const fetch = makeFetch(() => okResponse({ data: [{ id: 'model-a' }, { id: 'model-b' }] }), captured)
    return Effect.gen(function* () {
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['model-a', 'model-b'])
      expect(captured.url).toBe('http://lmstudio.test/v1/models')
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })

  it.effect('sends Authorization: Bearer <key> when llmApiKey is set', () => {
    const path = '/tmp/lms-models-with-key.json'
    writeSettings(path, {
      llmApiKey: 'sk-test-token',
      llmBaseUrl: 'http://lmstudio.test/v1',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const captured: Captured = {}
    const fetch = makeFetch(() => okResponse({ data: [{ id: 'auth-model' }] }), captured)
    return Effect.gen(function* () {
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['auth-model'])
      // Headers may be merged with HttpClient defaults; just assert ours is present.
      const headers = captured.headers as Record<string, string> | undefined
      expect(headers?.['Authorization'] ?? headers?.['authorization']).toBe('Bearer sk-test-token')
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })

  it.effect('omits Authorization header when llmApiKey is empty', () => {
    const path = '/tmp/lms-models-no-key.json'
    writeSettings(path, {
      llmApiKey: '',
      llmBaseUrl: 'http://lmstudio.test/v1',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const captured: Captured = {}
    const fetch = makeFetch(() => okResponse({ data: [{ id: 'x' }] }), captured)
    return Effect.gen(function* () {
      yield* listLmStudioModels()
      const headers = captured.headers as Record<string, string> | undefined
      expect(headers?.['Authorization'] ?? headers?.['authorization']).toBeUndefined()
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })

  it.effect('normalises base URLs without a trailing /v1 (lands on /v1/models)', () => {
    const path = '/tmp/lms-models-no-v1.json'
    writeSettings(path, {
      llmApiKey: '',
      llmBaseUrl: 'http://lmstudio.test:1235',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const captured: Captured = {}
    const fetch = makeFetch(() => okResponse({ data: [{ id: 'model-only' }] }), captured)
    return Effect.gen(function* () {
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual(['model-only'])
      expect(captured.url).toBe('http://lmstudio.test:1235/v1/models')
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })

  it.effect('returns empty when fetch rejects (unreachable LMStudio)', () => {
    const path = '/tmp/lms-models-unreachable.json'
    writeSettings(path, {
      llmApiKey: '',
      llmBaseUrl: 'http://lmstudio.test/v1',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const fetch = (() => Promise.reject(new Error('ECONNREFUSED'))) as typeof globalThis.fetch
    return Effect.gen(function* () {
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual([])
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })

  it.effect('returns empty when the response body fails schema decode', () => {
    const path = '/tmp/lms-models-garbage.json'
    writeSettings(path, {
      llmApiKey: '',
      llmBaseUrl: 'http://lmstudio.test/v1',
      llmMaxConcurrency: 4,
      llmModel: 'unused',
      sessionMaxTurns: 10,
    })
    const captured: Captured = {}
    const fetch = makeFetch(() => okResponse({ unexpected: 'shape' }), captured)
    return Effect.gen(function* () {
      const result = yield* listLmStudioModels()
      expect(result.models).toEqual([])
    }).pipe(Effect.provide(settingsLayerFor(path)), Effect.provideService(FetchHttpClient.Fetch, fetch))
  })
})
