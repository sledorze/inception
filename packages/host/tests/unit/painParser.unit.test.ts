/**
 * Unit tests for parsePainMd — parses the body text of PainItemOpened events
 * (the prose authors write when calling MCP `open-pain-item`).
 */
import { describe, expect, it } from 'vitest'
import { parsePainMd } from '../../src/domain/painParser.ts'

describe('parsePainMd', () => {
  it('returns an array', () => {
    expect(Array.isArray(parsePainMd(''))).toBe(true)
  })

  it('parses a minimal PAIN block', () => {
    const md = `## P1 — Some problem\n**Severity:** high\nSome detail.\n`
    const items = parsePainMd(md)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ id: 'P1', severity: 'high', status: 'open', title: 'Some problem' })
  })

  it('falls back to "unknown" severity when no Severity field', () => {
    const md = `## P2 — No severity\nJust text.\n`
    const items = parsePainMd(md)
    expect(items[0]?.severity).toBe('unknown')
  })

  it('skips non-P-prefixed sections', () => {
    const md = `## Overview\nSome intro.\n## P3 — Real item\n**Severity:** low\n`
    const items = parsePainMd(md)
    expect(items).toHaveLength(1)
    expect(items[0]?.id).toBe('P3')
  })

  it('extracts symptom and candidate-fix prose', () => {
    const md = `## P4 — With fields\n\n**Severity:** slows\n\n**Symptom:** sym\n\n**Candidate fix:** fix\n`
    const items = parsePainMd(md)
    expect(items[0]).toMatchObject({ candidateFix: 'fix', id: 'P4', symptom: 'sym' })
  })
})
