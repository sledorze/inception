/** @effect-diagnostics strictEffectProvide:off */
import { Effect, FileSystem, Layer, Path } from 'effect'
import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as NodePath from '@effect/platform-node/NodePath'
import * as NodeRuntime from '@effect/platform-node/NodeRuntime'
import { checkFileSizes, findStaleExemptions, type FileSize, type FileSizeConfig } from './FileSizeChecker.ts'

const THRESHOLD = 400

// Legacy outliers tracked under PAIN P84 (MCP find-pain-archive) — remediation removes the entry.
const EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/arch-dsl/src/hexagon.ts': 'P84 — DSL grammar; split once stable',
  'packages/host/src/adapters/driving/GeorgesToolkit.ts': 'P84 — split tool surface by concern',
  'packages/host/tests/unit/oxlint-rules.unit.test.ts': 'P84 — split fixture cases by rule',
}

const EXCLUDED_DIRS = new Set(['node_modules', 'dist', '.stryker-tmp', 'coverage', '.turbo', '.git', 'vendor'])

const SCAN_ROOTS = ['packages', 'e2e']

const findSourceFiles = (dir: string): Effect.Effect<string[], never, FileSystem.FileSystem | Path.Path> =>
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
      if (EXCLUDED_DIRS.has(entry)) {
        continue
      }
      const fullPath = path.join(dir, entry)
      const stat = yield* fs.stat(fullPath).pipe(Effect.orDie)
      if (stat.type === 'Directory') {
        results.push(...(yield* findSourceFiles(fullPath)))
      } else if (/\.(?:tsx?|mts|cts)$/u.test(entry)) {
        results.push(fullPath)
      }
    }

    return results
  })

const countLines = (content: string): number => content.split('\n').length

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const rootDir = path.resolve(import.meta.dirname ?? '.', '../../../..')

  const allFiles: string[] = []
  for (const sub of SCAN_ROOTS) {
    allFiles.push(...(yield* findSourceFiles(path.join(rootDir, sub))))
  }

  const sizes: FileSize[] = yield* Effect.forEach(
    allFiles,
    filePath =>
      fs.readFileString(filePath).pipe(
        Effect.orDie,
        Effect.map(content => ({
          lineCount: countLines(content),
          path: path.relative(rootDir, filePath),
        })),
      ),
    { concurrency: 16 },
  )

  const config: FileSizeConfig = { exemptions: EXEMPTIONS, threshold: THRESHOLD }
  const violations = checkFileSizes(sizes, config)
  const stale = findStaleExemptions(sizes, config)

  if (stale.length > 0) {
    process.stderr.write('\nStale exemptions (file is now within threshold — remove entry from EXEMPTIONS):\n')
    for (const p of stale) {
      process.stderr.write(`  ${p}\n`)
    }
  }

  if (violations.length > 0) {
    process.stderr.write('\nFile-size violations (P85 — modularity gate):\n')
    for (const v of violations) {
      process.stderr.write(`  ${v.path}\n    ${v.reason}\n`)
    }
    process.stderr.write(
      `\n${String(violations.length)} file(s) exceed ${String(THRESHOLD)} lines. Split by concern or add an exemption with a P84 reason.\n`,
    )
    process.exit(1)
  }

  if (stale.length > 0) {
    process.exit(1)
  }

  process.stdout.write(
    `File-size check passed (threshold ${String(THRESHOLD)}; ${String(Object.keys(EXEMPTIONS).length)} legacy exemption(s)).\n`,
  )
})

program.pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)), NodeRuntime.runMain)
