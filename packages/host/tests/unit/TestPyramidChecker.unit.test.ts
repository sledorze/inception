/**
 * Acceptance test for TestPyramidChecker (P86 fractal-hex, test pyramid mini-hex).
 *
 * Proves that cross-tier imports between laws/protocol/integration/unit
 * are flagged, while same-tier and helpers/fixtures imports pass.
 */
import { describe, expect, it } from '@effect/vitest'
import { checkTestPyramid } from '../../src/checks/TestPyramidChecker.ts'

describe('checkTestPyramid', () => {
  it('flags a laws spec importing a protocol helper', () => {
    const violations = checkTestPyramid([
      {
        content: `import { fake } from '../protocol/EventStore.spec.ts'\n`,
        path: 'packages/host/tests/laws/L1.1.spec.ts',
      },
    ])
    expect(violations).toHaveLength(1)
    const [v] = violations
    expect(v).toBeDefined()
    if (v === undefined) {
      return
    }
    expect(v.fromTier).toBe('laws')
    expect(v.toTier).toBe('protocol')
  })

  it('flags a unit test importing an integration fixture', () => {
    const violations = checkTestPyramid([
      {
        content: `import { setup } from '../integration/bootstrap.integration.test.ts'\n`,
        path: 'packages/host/tests/unit/foo.unit.test.ts',
      },
    ])
    expect(violations).toHaveLength(1)
    expect(violations[0]?.fromTier).toBe('unit')
    expect(violations[0]?.toTier).toBe('integration')
  })

  it('does NOT flag same-tier imports (laws → laws)', () => {
    const violations = checkTestPyramid([
      {
        content: `import { other } from '../laws/L0.1.spec.ts'\n`,
        path: 'packages/host/tests/laws/L0.4.spec.ts',
      },
    ])
    expect(violations).toHaveLength(0)
  })

  it('does NOT flag imports from tests/helpers/ or tests/fixtures/', () => {
    const violations = checkTestPyramid([
      {
        content: [
          `import { layer } from '../helpers/toolkitLayer.ts'`,
          `import { fixture } from '../fixtures/sample.ts'`,
        ].join('\n'),
        path: 'packages/host/tests/protocol/Foo.spec.ts',
      },
    ])
    expect(violations).toHaveLength(0)
  })

  it('does NOT flag imports from src/ or external packages', () => {
    const violations = checkTestPyramid([
      {
        content: [
          `import { EventStore } from '../../src/ports/driven/EventStore.ts'`,
          `import { Effect } from 'effect'`,
        ].join('\n'),
        path: 'packages/host/tests/unit/foo.unit.test.ts',
      },
    ])
    expect(violations).toHaveLength(0)
  })

  it('ignores files outside the test pyramid (perf, publish)', () => {
    const violations = checkTestPyramid([
      {
        content: `import { setup } from '../integration/bootstrap.integration.test.ts'\n`,
        path: 'packages/host/tests/perf/bench.ts',
      },
    ])
    expect(violations).toHaveLength(0)
  })

  it('reports multiple violations across multiple files', () => {
    const violations = checkTestPyramid([
      {
        content: `import { p } from '../protocol/X.spec.ts'`,
        path: 'packages/host/tests/laws/L1.spec.ts',
      },
      {
        content: `import { i } from '../integration/Y.integration.test.ts'`,
        path: 'packages/host/tests/unit/Z.unit.test.ts',
      },
    ])
    expect(violations).toHaveLength(2)
    expect(violations.map(v => `${v.fromTier}->${v.toTier}`).sort()).toEqual(['laws->protocol', 'unit->integration'])
  })
})
