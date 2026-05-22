/**
 * Acceptance test for FileSizeChecker (P85 green).
 *
 * Proves that:
 *   (a) A file at threshold passes
 *   (b) A file one line over threshold is flagged with an actionable reason
 *   (c) An exempted file is not flagged regardless of size
 *   (d) Stale exemptions (file now within threshold) are detected
 */
import { describe, expect, it } from '@effect/vitest'
import { checkFileSizes, findStaleExemptions, type FileSizeConfig } from '../../src/checks/FileSizeChecker.ts'

const config: FileSizeConfig = {
  exemptions: {
    'legacy/big.ts': 'P84 — split me',
  },
  threshold: 400,
}

describe('checkFileSizes', () => {
  it('passes a file at the threshold', () => {
    const violations = checkFileSizes([{ lineCount: 400, path: 'src/foo.ts' }], config)
    expect(violations).toHaveLength(0)
  })

  it('flags a file one line over threshold with an actionable reason', () => {
    const violations = checkFileSizes([{ lineCount: 401, path: 'src/bar.ts' }], config)
    expect(violations).toHaveLength(1)
    const [v] = violations
    expect(v).toBeDefined()
    if (v === undefined) {
      return
    }
    expect(v.path).toBe('src/bar.ts')
    expect(v.lineCount).toBe(401)
    expect(v.reason).toContain('threshold 400')
    expect(v.reason).toContain('breakdown-strategy')
  })

  it('does not flag an exempted file regardless of size', () => {
    const violations = checkFileSizes([{ lineCount: 9999, path: 'legacy/big.ts' }], config)
    expect(violations).toHaveLength(0)
  })

  it('flags multiple files in one pass', () => {
    const violations = checkFileSizes(
      [
        { lineCount: 100, path: 'src/small.ts' },
        { lineCount: 500, path: 'src/medium.ts' },
        { lineCount: 1000, path: 'src/huge.ts' },
        { lineCount: 9999, path: 'legacy/big.ts' },
      ],
      config,
    )
    expect(violations.map(v => v.path)).toEqual(['src/medium.ts', 'src/huge.ts'])
  })
})

describe('findStaleExemptions', () => {
  it('reports an exemption whose file is now within threshold', () => {
    const stale = findStaleExemptions([{ lineCount: 300, path: 'legacy/big.ts' }], config)
    expect(stale).toEqual(['legacy/big.ts'])
  })

  it('does not report an exemption still over threshold', () => {
    const stale = findStaleExemptions([{ lineCount: 9999, path: 'legacy/big.ts' }], config)
    expect(stale).toHaveLength(0)
  })

  it('ignores exemptions for files not present in the scan', () => {
    const stale = findStaleExemptions([], config)
    expect(stale).toHaveLength(0)
  })
})
