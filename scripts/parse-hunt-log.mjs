#!/usr/bin/env node
/**
 * Parse a "hunt-log:" frontmatter line out of a commit body and grade the
 * declared outputs. Stdin is the raw commit body; stdout is one of:
 *
 *   missing
 *   unparseable
 *   empty
 *   quality:<n>:<m>:<outputs csv>      — `n` non-{PAIN-only,none}, `m` total
 *
 * Exit code:
 *   0  quality outputs present (n ≥ 1)
 *   2  signal-worthy red (missing/unparseable/empty/only PAIN-only|none)
 *
 * The "low-quality" set is fixed: outputs whose only purpose is to log a
 * PAIN item or document a no-op hunt don't close the loop. See
 * `.claude/patterns/cycle-hunt.md` for the contract.
 *
 * Pure parse logic is exported as `parseHuntLog(body)` so unit tests can
 * exercise edge cases without spawning the process.
 */
import { readFileSync } from 'node:fs'
import process from 'node:process'

const LOW_QUALITY = new Set(['PAIN-only', 'none'])

/**
 * @param {string} body
 * @returns {{ kind: 'missing' }
 *         | { kind: 'unparseable', line: string }
 *         | { kind: 'empty', outputs: string[] }
 *         | { kind: 'quality', high: number, total: number, outputs: string[] }
 *         | { kind: 'low-quality', high: number, total: number, outputs: string[] }}
 */
export const parseHuntLog = body => {
  const line = body
    .split('\n')
    .map(l => l.trim())
    .find(l => l.startsWith('hunt-log:'))

  if (line === undefined) {
    return { kind: 'missing' }
  }

  const jsonText = line.slice('hunt-log:'.length).trim()
  let parsed
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    return { kind: 'unparseable', line }
  }

  const outputs = Array.isArray(parsed.outputs) ? parsed.outputs.map(String) : []
  if (outputs.length === 0) {
    return { kind: 'empty', outputs: [] }
  }

  const high = outputs.filter(o => !LOW_QUALITY.has(o)).length
  const total = outputs.length
  return high > 0 ? { high, kind: 'quality', outputs, total } : { high, kind: 'low-quality', outputs, total }
}

// ── CLI bridge ─────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const body = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8')
  const result = parseHuntLog(body)
  switch (result.kind) {
    case 'missing': {
      process.stdout.write('missing')
      process.exit(2)
      break
    }
    case 'unparseable': {
      process.stdout.write('unparseable')
      process.exit(2)
      break
    }
    case 'empty': {
      process.stdout.write('empty')
      process.exit(2)
      break
    }
    case 'low-quality': {
      process.stdout.write(`quality:${result.high}:${result.total}:${result.outputs.join(',')}`)
      process.exit(2)
      break
    }
    case 'quality': {
      process.stdout.write(`quality:${result.high}:${result.total}:${result.outputs.join(',')}`)
      process.exit(0)
      break
    }
  }
}
