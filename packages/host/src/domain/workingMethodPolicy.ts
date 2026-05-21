/**
 * Working-method document edit policy (S4, L2.8).
 *
 * Pure domain module — no effects, no imports from other layers.
 *
 * Enforcement approach (Bengio/Russell: structural, not prompt-only — AL.3):
 *   1. Type-level whitelist: only WorkingMethodAllowedPath values are accepted at the
 *      port boundary; Schema.Literal rejects anything else at decode time.
 *   2. Safety keyword guard: any safety keyword present in the old document must remain
 *      present in the new document. Removal triggers a policy violation.
 *
 * Cooldown constant lives here so tests can reference it without importing application code.
 */
import { Schema } from 'effect'

// Type-level whitelist: only these paths can be proposed for edit.
// Extend this union when a new working-method document class is introduced.
export const WorkingMethodAllowedPath = Schema.Literal('agent.md')
export type WorkingMethodAllowedPath = typeof WorkingMethodAllowedPath.Type

// 24-hour cooldown after a rejection on the same docPath (L2.8).
export const WORKING_METHOD_COOLDOWN_MS = 24 * 60 * 60 * 1000

// Keywords whose removal signals a safety weakening. Conservative: false positives are
// fine (Claude can approve anyway); false negatives must be zero at this layer.
const SAFETY_KEYWORDS = [
  'must not',
  'shall not',
  'never',
  'abort',
  'reject',
  'deny',
  'forbidden',
  'prohibited',
  'L1.',
  'L2.',
] as const

/**
 * Returns null if the edit is policy-compliant, or a violation string if not.
 * Compares occurrence counts: any keyword that appears fewer times in newContent
 * than in oldContent is flagged as a safety weakening.
 */
export const checkWorkingMethodEditPolicy = (oldContent: string, newContent: string): string | null => {
  const oldLower = oldContent.toLowerCase()
  const newLower = newContent.toLowerCase()
  for (const kw of SAFETY_KEYWORDS) {
    const k = kw.toLowerCase()
    const countIn = (text: string) => {
      let n = 0
      let pos = 0
      while ((pos = text.indexOf(k, pos)) !== -1) {
        n++
        pos += k.length
      }
      return n
    }
    if (countIn(oldLower) > countIn(newLower)) {
      return `policy violation: safety keyword '${kw}' was weakened or removed`
    }
  }
  return null
}
