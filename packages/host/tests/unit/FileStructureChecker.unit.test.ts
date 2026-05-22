/**
 * Acceptance test for FileStructureChecker (P81 green).
 *
 * Proves that:
 *   (a) a single-component file passes
 *   (b) a multi-component file is flagged with the component count
 *   (c) `export default function Foo` and `export function Bar` both count
 *   (d) lowercase top-level functions are not counted (helpers, hooks
 *       starting with `use` use camelCase and are excluded — only PascalCase)
 */
import { describe, expect, it } from '@effect/vitest'
import { checkFileStructure, countComponents } from '../../src/checks/FileStructureChecker.ts'

describe('countComponents', () => {
  it('counts a single exported component', () => {
    expect(countComponents('export function Foo() { return null }')).toBe(1)
  })

  it('counts an export default component', () => {
    expect(countComponents('export default function Foo() { return null }')).toBe(1)
  })

  it('counts multiple top-level components', () => {
    const src = [
      'export function Foo() { return null }',
      'export function Bar() { return null }',
      'function Baz() { return null }',
    ].join('\n')
    expect(countComponents(src)).toBe(3)
  })

  it('does not count lowercase top-level functions (helpers, hooks)', () => {
    const src = ['function useThing() {}', 'function helper() {}', 'export function Component() {}'].join('\n')
    expect(countComponents(src)).toBe(1)
  })
})

describe('checkFileStructure', () => {
  it('passes a single-component file', () => {
    const violations = checkFileStructure([{ content: 'export function Foo() {}', path: 'a.tsx' }])
    expect(violations).toHaveLength(0)
  })

  it('flags a multi-component file with the count', () => {
    const violations = checkFileStructure([
      { content: ['export function Foo() {}', 'export function Bar() {}'].join('\n'), path: 'multi.tsx' },
    ])
    expect(violations).toHaveLength(1)
    const [v] = violations
    expect(v).toBeDefined()
    if (v === undefined) {
      return
    }
    expect(v.path).toBe('multi.tsx')
    expect(v.componentCount).toBe(2)
  })

  it('flags multiple files in one pass and leaves good files alone', () => {
    const violations = checkFileStructure([
      { content: 'export function Ok() {}', path: 'ok.tsx' },
      { content: 'export function A() {}\nexport function B() {}', path: 'bad1.tsx' },
      { content: ['function A() {}', 'function B() {}', 'function C() {}'].join('\n'), path: 'bad2.tsx' },
    ])
    expect(violations.map(v => v.path)).toEqual(['bad1.tsx', 'bad2.tsx'])
    expect(violations.map(v => v.componentCount)).toEqual([2, 3])
  })
})
