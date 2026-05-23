/**
 * Protocol contract test for the MutationReport port.
 *
 * Parametrised over `InMemoryMutationReport` (fast) and `FileMutationReport`
 * (production — writes a temp file through `@effect/platform/FileSystem`).
 * The production adapter must agree with the in-memory fake on the
 * observable contract: an absent file yields `undefined`; a present file
 * yields `{ score, ageDays }`.
 */
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Cause, Effect, FileSystem, Layer, Option } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { FileMutationReport } from '../../src/adapters/driven/FileMutationReport.ts'
import { InMemoryMutationReport } from '../../src/adapters/driven/InMemoryMutationReport.ts'
import { MutationReport, MutationReportErrorTag } from '../../src/ports/driven/MutationReport.ts'

const sampleSnapshot = { ageDays: 1, score: 87 }

const sampleReport = {
  files: {
    'a.ts': {
      mutants: [{ status: 'Killed' }, { status: 'Killed' }, { status: 'Survived' }, { status: 'NoCoverage' }],
    },
  },
}

const fileLayer: Layer.Layer<MutationReport> = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const tmp = yield* fs.makeTempDirectoryScoped()
    const reportPath = `${tmp}/mutation.json`
    yield* fs.writeFileString(reportPath, JSON.stringify(sampleReport))
    return FileMutationReport.layer(reportPath)
  }),
).pipe(Layer.provide(NodeFileSystem.layer))

const absentFileLayer: Layer.Layer<MutationReport> = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const tmp = yield* fs.makeTempDirectoryScoped()
    return FileMutationReport.layer(`${tmp}/does-not-exist.json`)
  }),
).pipe(Layer.provide(NodeFileSystem.layer))

const malformedFileLayer: Layer.Layer<MutationReport> = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const tmp = yield* fs.makeTempDirectoryScoped()
    const reportPath = `${tmp}/mutation.json`
    yield* fs.writeFileString(reportPath, '{not valid json')
    return FileMutationReport.layer(reportPath)
  }),
).pipe(Layer.provide(NodeFileSystem.layer))

describe('MutationReport protocol contract', () => {
  describe('InMemoryMutationReport', () => {
    it.effect('read() returns the seeded snapshot', () =>
      Effect.gen(function* () {
        const port = yield* MutationReport
        const r = yield* port.read()
        expect(r).toEqual(sampleSnapshot)
      }).pipe(Effect.provide(InMemoryMutationReport.layer(sampleSnapshot))),
    )

    it.effect('read() returns undefined for absent snapshot', () =>
      Effect.gen(function* () {
        const port = yield* MutationReport
        const r = yield* port.read()
        expect(r).toBeUndefined()
      }).pipe(Effect.provide(InMemoryMutationReport.layer(undefined))),
    )
  })

  describe('FileMutationReport', () => {
    it.effect('read() parses the report and yields { score, ageDays }', () =>
      Effect.gen(function* () {
        const port = yield* MutationReport
        const r = yield* port.read()
        // 2 killed / 3 testable = 67 %
        expect(r?.score).toBe(67)
        expect(r?.ageDays).toBeGreaterThanOrEqual(0)
      }).pipe(Effect.provide(fileLayer), Effect.scoped),
    )

    it.effect('read() returns undefined when the file is absent', () =>
      Effect.gen(function* () {
        const port = yield* MutationReport
        const r = yield* port.read()
        expect(r).toBeUndefined()
      }).pipe(Effect.provide(absentFileLayer), Effect.scoped),
    )

    // Malformed JSON must surface as a typed `MutationReportError`, not a
    // Defect. Guard against the JSDoc claim regressing into a synchronous
    // throw inside `Effect.gen` (which turns into Die, bypassing mapError).
    it.effect('read() fails with MutationReportError on malformed JSON', () =>
      Effect.gen(function* () {
        const port = yield* MutationReport
        const result = yield* Effect.exit(port.read())
        expect(result._tag).toBe('Failure')
        // Inspect the Cause directly — `String(Exit)` formatting is not a
        // stable contract; reach for the typed _tag through Cause/Option.
        const failureTag =
          result._tag === 'Failure' ?
            Cause.findErrorOption(result.cause).pipe(Option.map(e => (e as { _tag: string })._tag))
          : Option.none()
        expect(failureTag).toEqual(Option.some(MutationReportErrorTag))
      }).pipe(Effect.provide(malformedFileLayer), Effect.scoped),
    )
  })
})
