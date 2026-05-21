/** @effect-diagnostics strictEffectProvide:off */
import { Effect, FileSystem, Layer, Path } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { checkPainArchiveFormat, listArchiveTestPaths } from './PainArchiveChecker.ts'

const archivePath = process.argv[2] ?? 'docs/PAIN-archive.md'

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const root = path.resolve(import.meta.dirname ?? '.', '../../../..')
  const content = yield* fs.readFileString(path.join(root, archivePath)).pipe(Effect.orDie)

  const testPaths = listArchiveTestPaths(content)
  const existenceEntries = yield* Effect.forEach(
    testPaths,
    p =>
      fs.exists(path.join(root, p)).pipe(
        Effect.orElseSucceed(() => false),
        Effect.map(exists => [p, exists] as const),
      ),
    { concurrency: 10 },
  )
  const existenceMap = new Map(existenceEntries)

  const violations = checkPainArchiveFormat(content, p => existenceMap.get(p) ?? false)

  if (violations.length > 0) {
    for (const v of violations) {
      process.stderr.write(`PAIN-archive violation: ${v.reason}\n  ${v.line}\n`)
    }
    process.exit(1)
  } else {
    process.stdout.write('check-pain-archive-format: OK\n')
  }
})

program.pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)), NodeRuntime.runMain)
