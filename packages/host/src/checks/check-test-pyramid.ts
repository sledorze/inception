/** @effect-diagnostics strictEffectProvide:off */
import { Effect, FileSystem, Layer, Path } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { checkTestPyramid, type TestFile } from './TestPyramidChecker.ts'

const TIER_DIRS = ['laws', 'protocol', 'integration', 'unit'] as const

const findFiles = (dir: string): Effect.Effect<string[], never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const exists = yield* fs.exists(dir).pipe(Effect.orDie)
    if (!exists) {
      return []
    }
    const entries = yield* fs.readDirectory(dir).pipe(Effect.orDie)
    const results: string[] = []
    for (const entry of entries) {
      const fullPath = path.join(dir, entry)
      const stat = yield* fs.stat(fullPath).pipe(Effect.orDie)
      if (stat.type === 'Directory') {
        results.push(...(yield* findFiles(fullPath)))
      } else if (/\.(?:spec|test)\.tsx?$/u.test(entry)) {
        results.push(fullPath)
      }
    }
    return results
  })

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const rootDir = path.resolve(import.meta.dirname ?? '.', '../../../..')
  const allFiles: string[] = []
  for (const tier of TIER_DIRS) {
    allFiles.push(...(yield* findFiles(path.join(rootDir, 'packages/host/tests', tier))))
  }

  const records: TestFile[] = yield* Effect.forEach(
    allFiles,
    filePath =>
      fs.readFileString(filePath).pipe(
        Effect.orDie,
        Effect.map(content => ({ content, path: path.relative(rootDir, filePath) })),
      ),
    { concurrency: 16 },
  )

  const violations = checkTestPyramid(records)

  if (violations.length > 0) {
    process.stderr.write('\nTest-pyramid violations (P86 fractal-hex, test pyramid mini-hex):\n')
    for (const v of violations) {
      process.stderr.write(`  ${v.path}\n    imports ${v.toTier} from ${v.fromTier}: ${v.importPath}\n`)
    }
    process.stderr.write(
      `\n${String(violations.length)} cross-tier import(s). Move shared code to tests/helpers/ or tests/fixtures/.\n`,
    )
    process.exit(1)
  }

  process.stdout.write('Test-pyramid check passed (no cross-tier imports).\n')
})

program.pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)), NodeRuntime.runMain)
