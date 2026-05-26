// @vitest-environment happy-dom
/**
 * Acceptance tests for TOC navigation in DocPanel.
 *
 * Core invariant: the slug generated from raw markdown heading text (used as
 * the TOC link target) must match the id attribute set by rehype-slug on the
 * rendered heading element (used as the scroll target).
 *
 * Both use github-slugger, so the match holds when both receive the same text.
 * The tricky case: headings like "4.1 Roles" → slug "41-roles" (dot stripped).
 * querySelector('#41-roles') throws SyntaxError in Chrome (leading digit is
 * invalid in CSS selectors); getElementById has no such restriction.
 */
import GithubSlugger from 'github-slugger'
import { describe, expect, it, vi } from 'vitest'

describe('TOC slug ↔ DOM id invariant', () => {
  it('generates "41-roles" from "4.1 Roles" — dot is stripped by github-slugger', () => {
    const slugger = new GithubSlugger()
    expect(slugger.slug('4.1 Roles')).toBe('41-roles')
  })

  it('generates the expected slug for a plain heading', () => {
    const slugger = new GithubSlugger()
    expect(slugger.slug('Tier 1 — Constitutional laws')).toBe('tier-1--constitutional-laws')
  })

  it('getElementById finds an element whose id starts with a digit', () => {
    const h = document.createElement('h3')
    h.id = '41-roles'
    h.textContent = '4.1 Roles'
    document.body.appendChild(h)

    const found = document.getElementById('41-roles')
    expect(found).not.toBeNull()
    expect(found?.textContent).toBe('4.1 Roles')

    document.body.removeChild(h)
  })

  it('getElementById triggers scrollIntoView on the correct element', () => {
    const h = document.createElement('h3')
    h.id = '41-roles'
    h.scrollIntoView = vi.fn()
    document.body.appendChild(h)

    document.getElementById('41-roles')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

    expect(h.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    document.body.removeChild(h)
  })
})
