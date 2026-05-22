export type TodoStatus = 'todo' | 'in-progress' | 'done' | 'blocked' | 'parked'

export function toEventSeverity(raw: string): 'P0' | 'P1' | 'P2' | 'P3' {
  const lower = raw.toLowerCase()
  if (lower.includes('block')) {
    return 'P0'
  }
  if (lower.includes('slow')) {
    return 'P1'
  }
  return 'P2'
}
