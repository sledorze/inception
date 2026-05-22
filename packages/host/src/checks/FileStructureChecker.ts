/**
 * Pure validator for frontend file structure.
 *
 * Enforces "one React component per file" — a top-level PascalCase
 * function definition counted as a component. Files with more than one
 * are flagged so they can be split, keeping the import graph narrow and
 * the design-system seams clear.
 *
 * Caller supplies the (path, content) records so the checker stays pure
 * and testable; the CLI runner walks the filesystem and feeds them in.
 */

export interface SourceFile {
  readonly content: string
  readonly path: string
}

export interface FileStructureViolation {
  readonly componentCount: number
  readonly path: string
}

// Matches top-level React component definitions by PascalCase function name.
// Covers: function Foo(, export function Foo(, export default function Foo(
const COMPONENT_DEF_RE = /^(?:export\s+(?:default\s+)?)?function\s+[A-Z][a-zA-Z0-9]*/gmu

export const countComponents = (content: string): number => (content.match(COMPONENT_DEF_RE) ?? []).length

export const checkFileStructure = (files: readonly SourceFile[]): readonly FileStructureViolation[] => {
  const violations: FileStructureViolation[] = []
  for (const file of files) {
    const count = countComponents(file.content)
    if (count > 1) {
      violations.push({ componentCount: count, path: file.path })
    }
  }
  return violations
}
