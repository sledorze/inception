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

export function removePainBlock(content: string, painId: string): string {
  const SEP = /\n---\n/
  const parts = content.split(SEP)
  const filtered = parts.filter(part => !new RegExp(`^\\s*## ${painId}\\s*[—–-]`, 'u').test(part.trim()))
  if (filtered.length === parts.length) {
    return content
  }
  return filtered.join('\n---\n')
}

export function updateTodoStatus(content: string, todoId: string, newStatus: TodoStatus): string {
  const escaped = todoId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^(- )\\[(?:todo|in-progress|done|blocked|parked)\\]( \\*\\*${escaped}\\*\\*.*)$`, 'mu')
  return content.replace(re, `$1[${newStatus}]$2`)
}
