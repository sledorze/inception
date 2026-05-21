/** @effect-diagnostics strictEffectProvide:off */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkPainArchiveFormat } from './PainArchiveChecker.ts'

const archivePath = process.argv[2] ?? 'docs/PAIN-archive.md'
const root = process.cwd()
const fullPath = resolve(root, archivePath)

if (!existsSync(fullPath)) {
  process.stderr.write(`check-pain-archive-format: cannot read ${fullPath}\n`)
  process.exit(1)
}

const content = readFileSync(fullPath, 'utf8')

const violations = checkPainArchiveFormat(content, p => existsSync(resolve(root, p)))

if (violations.length > 0) {
  for (const v of violations) {
    process.stderr.write(`PAIN-archive violation: ${v.reason}\n  ${v.line}\n`)
  }
  process.exit(1)
}

process.stdout.write('check-pain-archive-format: OK\n')
