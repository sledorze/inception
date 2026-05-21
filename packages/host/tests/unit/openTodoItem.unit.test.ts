/**
 * Unit tests for openTodoItem + updateTodoStatus (S18).
 *
 * Verifies:
 *  (a) emits TodoItemOpened event with correct fields
 *  (b) appends item line to the correct phase section in TODO.md
 *  (c) creates a new phase section when phase is not found
 *  (d) updateTodoStatus replaces bracket for the right todoId only
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from '@effect/vitest'
import { Effect, Layer, Schema } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { InMemoryContentStore } from '../../src/adapters/driven/InMemoryContentStore.ts'
import { InMemoryEventStore } from '../../src/adapters/driven/InMemoryEventStore.ts'
import { openTodoItem } from '../../src/application/openTodoItem.ts'
import { updateTodoStatus } from '../../src/domain/workItemHelpers.ts'
import { EventKind, TodoItemOpenedPayload } from '../../src/domain/events.ts'
import { EventStore } from '../../src/ports/driven/EventStore.ts'

const baseLayer = Layer.mergeAll(InMemoryEventStore.layer, InMemoryContentStore.layer, NodeFileSystem.layer)

// ─── updateTodoStatus (pure) ──────────────────────────────────────────────────

describe('updateTodoStatus', () => {
  const md = [
    '## Phase 1\n',
    '- [todo] **1.1** First task',
    '- [todo] **1.2** Second task',
    '- [in-progress] **1.3** Third task',
  ].join('\n')

  it('updates the matching todoId bracket', () => {
    const result = updateTodoStatus(md, '1.1', 'done')
    expect(result).toContain('- [done] **1.1** First task')
    expect(result).toContain('- [todo] **1.2** Second task')
  })

  it('does not touch other items', () => {
    const result = updateTodoStatus(md, '1.3', 'done')
    expect(result).toContain('- [done] **1.3** Third task')
    expect(result).toContain('- [todo] **1.1** First task')
  })

  it('returns unchanged content when todoId not found', () => {
    expect(updateTodoStatus(md, '9.9', 'done')).toBe(md)
  })
})

// ─── openTodoItem (Effect) ────────────────────────────────────────────────────

describe('openTodoItem', () => {
  let tmpDir: string

  const existingTodoMd = ['# TODO', '', '## Phase 18 — MCP-first', '', '- [todo] **18.1** Existing item', ''].join('\n')

  function makeRepoRoot(content = existingTodoMd): string {
    tmpDir = mkdtempSync(join(tmpdir(), 'inception-test-'))
    mkdirSync(join(tmpDir, 'docs'), { recursive: true })
    writeFileSync(join(tmpDir, 'docs', 'TODO.md'), content)
    return tmpDir
  }

  function cleanUp() {
    if (tmpDir) {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  }

  it.effect('emits TodoItemOpened event with correct fields', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openTodoItem({
          phase: '18 — MCP-first',
          repoRoot,
          status: 'todo',
          title: 'New task',
          todoId: '18.2',
        })

        const store = yield* EventStore
        const events = yield* store.query({ kind: [EventKind.TodoItemOpened] }).pipe(Effect.orDie)
        expect(events).toHaveLength(1)

        const payload = yield* Schema.decodeUnknownEffect(TodoItemOpenedPayload)(events[0]!.payload).pipe(Effect.orDie)
        expect(payload.todoId).toBe('18.2')
        expect(payload.title).toBe('New task')
        expect(payload.status).toBe('todo')
        expect(payload.phase).toBe('18 — MCP-first')
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('appends item under existing phase section', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openTodoItem({
          phase: '18 — MCP-first',
          repoRoot,
          status: 'todo',
          title: 'Second item',
          todoId: '18.3',
        })
        const content = readFileSync(join(repoRoot, 'docs', 'TODO.md'), 'utf8')
        expect(content).toContain('- [todo] **18.3** Second item')
        expect(content).toContain('- [todo] **18.1** Existing item')
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )

  it.effect('creates new phase section when phase not found', () =>
    Effect.gen(function* () {
      const repoRoot = makeRepoRoot()
      try {
        yield* openTodoItem({
          phase: '19 — Brand new phase',
          repoRoot,
          status: 'todo',
          title: 'Brand new item',
          todoId: '19.1',
        })
        const content = readFileSync(join(repoRoot, 'docs', 'TODO.md'), 'utf8')
        expect(content).toContain('## Phase 19 — Brand new phase')
        expect(content).toContain('- [todo] **19.1** Brand new item')
      } finally {
        cleanUp()
      }
    }).pipe(Effect.provide(baseLayer)),
  )
})
