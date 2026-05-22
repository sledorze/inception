/**
 * Pure validator for source file line counts.
 *
 * Files exceeding `threshold` lines are flagged unless their path appears in
 * `exemptions` (legacy outliers tracked under PAIN P84 via MCP find-pain-archive). The exemption
 * map carries a reason string so the violation message can guide remediation.
 *
 * Rationale: oversized files (a) tax AI agents that must read/search them, and
 * (b) almost always co-locate multiple concerns that should be split, after
 * which dependency-cruiser rules can narrow import-rights between the parts.
 *
 * Caller supplies the FileSize records so the checker stays pure and testable.
 */

export interface FileSize {
  readonly lineCount: number
  readonly path: string
}

export interface FileSizeViolation {
  readonly lineCount: number
  readonly path: string
  readonly reason: string
}

export interface FileSizeConfig {
  /** Legacy outliers exempted from the threshold; map value is the remediation reason. */
  readonly exemptions: Readonly<Record<string, string>>
  readonly threshold: number
}

export const checkFileSizes = (files: readonly FileSize[], config: FileSizeConfig): readonly FileSizeViolation[] => {
  const violations: FileSizeViolation[] = []

  for (const file of files) {
    const exemptionReason = config.exemptions[file.path]
    if (exemptionReason !== undefined) {
      continue
    }
    if (file.lineCount > config.threshold) {
      violations.push({
        lineCount: file.lineCount,
        path: file.path,
        reason: `file has ${String(file.lineCount)} lines (threshold ${String(config.threshold)}); split by concern — see .claude/patterns/breakdown-strategy.md and tighten dependency-cruiser rules on the resulting modules`,
      })
    }
  }

  return violations
}

/**
 * Reports exemption entries whose underlying file has shrunk to or below the
 * threshold — they can be removed from the exemption list to re-engage the gate.
 */
export const findStaleExemptions = (files: readonly FileSize[], config: FileSizeConfig): readonly string[] => {
  const sizeByPath = new Map(files.map(f => [f.path, f.lineCount]))
  const stale: string[] = []
  for (const path of Object.keys(config.exemptions)) {
    const size = sizeByPath.get(path)
    if (size !== undefined && size <= config.threshold) {
      stale.push(path)
    }
  }
  return stale
}
