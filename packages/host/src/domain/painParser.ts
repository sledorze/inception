import type { PainItem } from './loopHealth.ts'

/**
 * Parses the body text of a PainItemOpened event (the same prose authors write
 * when calling MCP `open-pain-item`) — extracts severity, symptom, candidate-fix
 * fields from "## P<n> — <title>" sections. Used by EventStoreAdminQuery.pain()
 * to enrich the projection with fields that aren't on the event payload itself.
 */
export const parsePainMd = (md: string): readonly PainItem[] => {
  const items: PainItem[] = []
  const blocks = md.split(/^## /mu).slice(1)
  for (const block of blocks) {
    const headerMatch = /^(P\d+) — (.+)/u.exec(block)
    if (headerMatch === null) {
      continue
    }
    const id = headerMatch[1] ?? ''
    const title = headerMatch[2]?.trim() ?? ''
    const severityMatch = /\*\*Severity:\*\*\s*(.+)/u.exec(block)
    const severity = severityMatch?.[1]?.trim() ?? 'unknown'
    const symptomMatch = /\*\*Symptom:\*\*\s*(.+)/u.exec(block)
    const symptom = symptomMatch?.[1]?.trim()
    const candidateFixMatch = /\*\*Candidate fix:\*\*\s*(.+)/u.exec(block)
    const candidateFix = candidateFixMatch?.[1]?.trim()
    items.push({ candidateFix, id, severity, status: 'open', symptom, title })
  }
  return items
}
