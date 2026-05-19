import { describe, expect, it } from 'vitest'
import { cn, navLinkClass } from './utils.ts'

describe(cn, () => {
  it('merges class names', () => {
    expect(cn('a', 'b')).toBe('a b')
  })

  it('resolves tailwind conflicts — last one wins', () => {
    expect(cn('p-4', 'p-2')).toBe('p-2')
  })

  it('drops falsy values', () => {
    expect(cn('a', false, undefined, null, 'b')).toBe('a b')
  })

  it('supports conditional object syntax', () => {
    expect(cn({ 'text-blue-500': false, 'text-red-500': true })).toBe('text-red-500')
  })
})

describe(navLinkClass, () => {
  it('includes active styles when isActive is true', () => {
    const cls = navLinkClass(true)
    expect(cls).toContain('bg-muted')
    expect(cls).toContain('font-semibold')
  })

  it('includes hover styles when isActive is false', () => {
    const cls = navLinkClass(false)
    expect(cls).toContain('hover:bg-accent')
    expect(cls).not.toContain('bg-muted')
  })
})
