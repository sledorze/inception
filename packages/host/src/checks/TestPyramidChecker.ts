/**
 * Pure validator for test-tier isolation (P86 fractal-hex, test pyramid mini-hex).
 *
 * Test files are organized into four tiers under `packages/host/tests/`:
 * `laws/`, `protocol/`, `integration/`, `unit/`. Each tier has a distinct
 * scope and friction level. Cross-tier imports blur that distinction —
 * a unit test pulling in an integration fixture loses its unit-ness, a
 * laws spec pulling protocol helpers couples invariant proof to adapter
 * choice. Shared infrastructure lives in `tests/helpers/` (already used
 * by toolkit layer composition) and `tests/fixtures/`.
 *
 * Caller supplies the (path, content) records so the checker stays pure
 * and testable.
 */

export interface TestFile {
  readonly content: string
  readonly path: string
}

export interface TestPyramidViolation {
  readonly fromTier: TestTier
  readonly importPath: string
  readonly path: string
  readonly toTier: TestTier
}

export type TestTier = 'integration' | 'laws' | 'protocol' | 'unit'

const TIERS: readonly TestTier[] = ['laws', 'protocol', 'integration', 'unit']

const tierOf = (path: string): TestTier | undefined => {
  for (const tier of TIERS) {
    if (path.includes(`/tests/${tier}/`)) {
      return tier
    }
  }
  return undefined
}

const IMPORT_RE = /^import\s[\s\S]*?from\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gmu

const extractImports = (content: string): readonly string[] => {
  const paths: string[] = []
  let match: RegExpExecArray | null
  while ((match = IMPORT_RE.exec(content)) !== null) {
    const importPath = match[1] ?? match[2]
    if (importPath !== undefined) {
      paths.push(importPath)
    }
  }
  return paths
}

const importedTier = (importPath: string): TestTier | undefined => {
  for (const tier of TIERS) {
    // Matches `../protocol/X`, `tests/protocol/X`, or `./protocol/X` — but not
    // arbitrary substrings like 'integration' inside a src filename, because
    // we require a trailing slash separating the tier from the rest of the path.
    if (importPath.includes(`/${tier}/`)) {
      return tier
    }
  }
  return undefined
}

export const checkTestPyramid = (files: readonly TestFile[]): readonly TestPyramidViolation[] => {
  const violations: TestPyramidViolation[] = []
  for (const file of files) {
    const fromTier = tierOf(file.path)
    if (fromTier === undefined) {
      continue
    }
    for (const importPath of extractImports(file.content)) {
      const toTier = importedTier(importPath)
      if (toTier !== undefined && toTier !== fromTier) {
        violations.push({ fromTier, importPath, path: file.path, toTier })
      }
    }
  }
  return violations
}
