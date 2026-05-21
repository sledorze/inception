/**
 * Unit tests for openPainItem (S18).
 *
 * Verifies:
 *  (a) emits PainItemOpened event with correct painId / severity / bodyRef
 *  (b) stores body in ContentStore
 *  (c) appends block to PAIN.md
 *  (d) removePainBlock helper removes exactly the matching section
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer, Schema } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { openPainItem } from '../../src/application/openPainItem.ts'
import { removePainBlock } from '../../src/domain/workItemHelpers.ts'
import { EventKind, PainItemOpenedPayload } from '../../src/domain/events.ts'
import { ContentStore } from '../../src/ports/driven/ContentStore.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryContentStore.layer, NodeFileSystem.layer)

// ─── removePainBlock (pure) ───────────────────────────────────────────────────

describe('removePainBlock', () => {
  const md = `# PAIN Log\n\n---\n\n## P87 — Archive growing\n\nbody87\n\n---\n\n## P88 — MCP gap\n\nbody88\n`

  it('removes the matching block', () => {
    const result = removePainBlock(md, 'P87')
    expect(result).not.toContain('## P87')
    expect(result).toContain('## P88')
  })

  it('leaves content unchanged when id not found', () => {
    expect(removePainBlock(md, 'P99')).toBe(md)
  })

  it('removes the only block', () => {
    const single = `# Header\n\n---\n\n## P1 — Title\n\nbody\n`
    const result = removePainBlock(single, 'P1')
    expect(result).not.toContain('## P1')
  })
})

// ─── openPainItem (Effect) ────────────────────────────────────────────────────

describe('openPainItem', () => {
  let tmpDir: string

  function makeRepoRoot(): string {
    tmpDir = mkdtempSync(join(tmpdir(), 'inception-test-'))
    mkdirSync(join(tmpDir, 'docs'), { recursive: true })
    writeFileSync(join(tmpDir, 'docs', 'PAIN.md'), '# PAIN Log\n\nRunning record.\n\n---\n\n<!-- existing -->\n')
    return tmpDir
  }

  function cleanUp() {
    if (tmpDir) {
      rmSync(tmpDir, { force: true, recursive: true })
    }
  }

  it.effect('emits PainItemOpened event and stores body in ContentStore', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openPainItem({
          body: '## P89 — Test item\n\n**Severity:** slows (test)\n\n**Symptom:** x',
          painId: 'P89',
          repoRoot,
          severity: 'slows',
          title: 'Test item',
        })

        const store = yield* EventStore
        const events = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
        expect(events).toHaveLength(1)

        const payload = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(events[0]!.payload).pipe(Effect.orDie)
        expect(payload.painId).toBe('P89')
        expect(payload.title).toBe('Test item')
        expect(payload.severity).toBe('P1') // 'slows' → P1

        const contentStore = yield* ContentStore
        const bytes = yield* contentStore.get(payload.bodyRef).pipe(Effect.orDie)
        expect(new TextDecoder().decode(bytes)).toContain('P89')
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('appends block to PAIN.md', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openPainItem({
          body: '## P90 — Another\n\nbody',
          painId: 'P90',
          repoRoot,
          severity: 'blocks',
          title: 'Another',
        })

        const content = readFileSync(join(repoRoot, 'docs', 'PAIN.md'), 'utf8')
        expect(content).toContain('## P90')
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('maps block severity correctly', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openPainItem({
          body: '## P91 — Blocker\n\nbody',
          painId: 'P91',
          repoRoot,
          severity: 'blocks work',
          title: 'Blocker',
        })
        const store = yield* EventStore
        const events = yield* store.query({ kind: [EventKind.PainItemOpened] }).pipe(Effect.orDie)
        const payload = yield* Schema.decodeUnknownEffect(PainItemOpenedPayload)(events[0]!.payload).pipe(Effect.orDie)
        expect(payload.severity).toBe('P0') // 'blocks work' → P0
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )
})
