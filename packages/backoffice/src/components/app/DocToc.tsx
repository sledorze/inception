import GithubSlugger from 'github-slugger'
import { Button } from '@app/design-system/button'
import { cn } from '@app/design-system/utils'

interface Props {
  content: string
  activeId: string | null
  onSelect: (id: string) => void
}

interface Heading {
  level: number
  text: string
  id: string
}

function extractHeadings(markdown: string): Heading[] {
  const slugger = new GithubSlugger()
  const headings: Heading[] = []
  for (const line of markdown.split('\n')) {
    const m = line.match(/^(#{1,3})\s+(.+)$/)
    if (m !== null && m[1] !== undefined && m[2] !== undefined) {
      const text = m[2].trim()
      headings.push({ id: slugger.slug(text), level: m[1].length, text })
    }
  }
  return headings
}

export function DocToc({ content, activeId, onSelect }: Props) {
  const headings = extractHeadings(content)
  if (headings.length === 0) {
    return null
  }

  return (
    <nav aria-label="Table of contents" className="space-y-0.5 text-xs">
      {headings.map(h => (
        <Button
          key={h.id}
          className={cn(
            'block w-full justify-start py-0.5 text-left',
            h.level === 2 && 'pl-4',
            h.level === 3 && 'pl-6',
            activeId === h.id ? 'font-medium text-foreground' : 'text-muted-foreground',
          )}
          onClick={() => onSelect(h.id)}
          size="sm"
          type="button"
          variant="ghost"
        >
          {h.text}
        </Button>
      ))}
    </nav>
  )
}
