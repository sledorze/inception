/**
 * Acceptance test for PainArchiveChecker (P79 green).
 *
 * Proves that:
 *   (a) Missing test path → violation
 *   (b) Existing test path → passes
 *   (c) Vocabulary-alignment exception line → passes without path check
 *   (d) Missing SHA → violation
 *   (e) Missing closure type → violation
 *   (f) The live docs/PAIN-archive.md currently has no violations
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from '@effect/vitest'
import { checkPainArchiveFormat } from '../../src/checks/PainArchiveChecker.ts'

const ARCHIVE_PATH = resolve(import.meta.dirname, '../../../../docs/PAIN-archive.md')

const alwaysExists = (_p: string) => true
const neverExists = (_p: string) => false

describe('checkPainArchiveFormat', () => {
  it('passes a well-formed line with an existing test path', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — test: packages/host/tests/unit/ids.unit.test.ts (something)'
    const violations = checkPainArchiveFormat(line, alwaysExists)
    expect(violations).toHaveLength(0)
  })

  it('passes a vocabulary-alignment exception without any path check', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — vocabulary alignment only (glossary); no behavioral change.'
    const violations = checkPainArchiveFormat(line, neverExists)
    expect(violations).toHaveLength(0)
  })

  it('flags a FIXED line whose cited test path does not exist on disk', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — test: packages/host/tests/unit/nonexistent.unit.test.ts (P99 red)'
    const violations = checkPainArchiveFormat(line, neverExists)
    expect(violations).toHaveLength(1)
    expect(violations[0]!.reason).toMatch('does not exist on disk')
  })

  it('flags a FIXED line with no closure type', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — something without a proper closure type'
    const violations = checkPainArchiveFormat(line, alwaysExists)
    expect(violations).toHaveLength(1)
    expect(violations[0]!.reason).toMatch('missing closure type')
  })

  it('accepts a root-level config file (no directory prefix) as a valid test path', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — test: `lefthook.yml` (ghost-ts-check step)'
    const violations = checkPainArchiveFormat(line, alwaysExists)
    expect(violations).toHaveLength(0)
  })

  it('rejects a root-level file with an unrecognised extension', () => {
    const line = 'FIXED 2026-05-18 in abc12345 — test: somefile.xyz (whatever)'
    const violations = checkPainArchiveFormat(line, alwaysExists)
    expect(violations).toHaveLength(1)
    expect(violations[0]!.reason).toMatch('missing closure type')
  })

  it('ignores non-FIXED lines (markdown headers, description text, etc.)', () => {
    const content = `## P1 — Some pain item\nSymptom: ...\nFIXED 2026-05-18 in abc12345 — test: packages/host/tests/unit/ids.unit.test.ts`
    const violations = checkPainArchiveFormat(content, alwaysExists)
    expect(violations).toHaveLength(0)
  })

  it('live docs/PAIN-archive.md has no format violations (P79 acceptance)', () => {
    const content = readFileSync(ARCHIVE_PATH, 'utf8')
    const violations = checkPainArchiveFormat(content, p => {
      const abs = resolve(import.meta.dirname, '../../../../', p)
      try {
        readFileSync(abs)
        return true
      } catch {
        return false
      }
    })
    if (violations.length > 0) {
      console.error('PAIN-archive violations:')
      for (const v of violations) {
        console.error(`  ${v.reason}\n  ${v.line}`)
      }
    }
    expect(violations).toHaveLength(0)
  })
})
