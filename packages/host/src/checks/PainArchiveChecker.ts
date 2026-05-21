/**
 * Pure validator for docs/PAIN-archive.md closure lines.
 *
 * Scans FIXED blocks (from "FIXED" line to the next "---" separator).
 * Each block must satisfy one of:
 *   - Contains "vocabulary alignment" (no path required)
 *   - Contains a "test: <path>" citation where the path exists on disk
 *
 * The archive uses both 8-char commit SHAs and branch/commit-message identifiers;
 * both are accepted. Multi-line FIXED blocks (where test: appears on a subsequent
 * continuation line, possibly at the start of the line with no preceding separator)
 * are handled by scanning the whole block.
 *
 * Paths may appear bare or wrapped in backticks; backticks are stripped before
 * the existence check. Non-file evidence (pnpm commands, tool names, descriptive
 * phrases) is skipped — only paths with a recognised file-tree prefix are checked.
 *
 * Caller provides the fileExists predicate so the function stays pure and testable.
 */

export interface PainArchiveViolation {
  readonly line: string
  readonly reason: string
}

// Matches "test: <path>" where the prefix is either:
//   - [—.] (em-dash or period) followed by a space, or
//   - the start of a line (^ with m flag, for multi-line continuation blocks)
// Backtick quoting is stripped via the optional [`]? before the path.
// [^\s`]+ captures up to the first whitespace or backtick, avoiding trailing punctuation.
const TEST_PATH_RE = /(?:(?:[—.] )|^)test: [`]?([^\s`]+)/gm

// Only treat captured tokens as file paths when they start with a known repo prefix,
// OR are root-level files (no '/' in path) with a recognized file extension.
// Non-file evidence (pnpm commands, tool names like "tsgo", descriptive phrases like
// "presence") does not carry a recognised prefix and is silently skipped.
const FILE_PATH_PREFIXES = [
  'packages/',
  'e2e/',
  'docs/',
  'formal/',
  'scripts/',
  '.claude/',
  'kernel/',
  'tests/',
  '.github/',
]

const ROOT_FILE_EXTENSIONS = ['.yml', '.yaml', '.json', '.toml', '.md', '.sh', '.ts', '.tsx']

const VOCAB_ALIGNMENT = 'vocabulary alignment'

function isRecognisedPath(p: string): boolean {
  if (FILE_PATH_PREFIXES.some(prefix => p.startsWith(prefix))) {
    return true
  }
  // Root-level config/source files have no '/' separator
  if (!p.includes('/')) {
    return ROOT_FILE_EXTENSIONS.some(ext => p.endsWith(ext))
  }
  return false
}

function extractTestPaths(block: string): string[] {
  const paths: string[] = []
  for (const m of block.matchAll(TEST_PATH_RE)) {
    const p = m[1]!
    if (isRecognisedPath(p)) {
      paths.push(p)
    }
  }
  return paths
}

export function listArchiveTestPaths(content: string): readonly string[] {
  const paths: string[] = []
  for (const block of content.split(/\n---\n/)) {
    paths.push(...extractTestPaths(block))
  }
  return [...new Set(paths)]
}

export function checkPainArchiveFormat(
  content: string,
  fileExists: (path: string) => boolean,
): readonly PainArchiveViolation[] {
  const violations: PainArchiveViolation[] = []

  // Split into blocks delimited by horizontal rules (--- lines).
  // Each block may contain zero or one FIXED statement.
  const blocks = content.split(/\n---\n/)

  for (const block of blocks) {
    // Only process blocks that contain a FIXED line.
    const fixedLineMatch = block.match(/^(FIXED [^\n]+)/m)
    if (fixedLineMatch === null) {
      continue
    }

    const fixedLine = fixedLineMatch[1]!

    if (block.includes(VOCAB_ALIGNMENT)) {
      continue
    }

    const paths = extractTestPaths(block)
    if (paths.length === 0) {
      violations.push({
        line: fixedLine,
        reason: 'missing closure type: no "test: <path>" or "vocabulary alignment" found in block',
      })
      continue
    }

    for (const p of paths) {
      if (!fileExists(p)) {
        violations.push({ line: fixedLine, reason: `cited test path does not exist on disk: ${p}` })
      }
    }
  }

  return violations
}
