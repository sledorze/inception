/**
 * Acceptance test for P-alfred-no-escalation-on-blocked-goal.
 *
 * Verifies agent.md contains the escalation rule that instructs Georges
 * (and Alfred, when operating via the same context) to file a PAIN item
 * whenever a goal cannot be pursued due to missing data or absent evidence.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const AGENT_MD = readFileSync(join(import.meta.dirname, '../../src/bootstrap/agent.md'), 'utf8')

describe('agent.md escalation rule (P-alfred-no-escalation-on-blocked-goal)', () => {
  it('contains the open-pain-item escalation instruction', () => {
    expect(AGENT_MD).toContain('open-pain-item')
  })

  it('mentions the [BLOCKED] title convention', () => {
    expect(AGENT_MD).toContain('[BLOCKED]')
  })

  it('covers the "cannot pursue a goal" trigger condition', () => {
    expect(AGENT_MD.toLowerCase()).toContain('cannot pursue')
  })
})
