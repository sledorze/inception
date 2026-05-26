import GithubSlugger from 'github-slugger'
import { useEffect, useRef } from 'react'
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
  const activeRef = useRef<HTMLButtonElement>(null)

  // Keep the active TOC item visible without jerking the sidebar on every scroll tick.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  if (headings.length === 0) {
    return null
  }

  return (
    <nav aria-label="Table of contents" className="space-y-0.5 text-xs">
      {headings.map(h => {
        const isActive = activeId === h.id
        return (
          <Button
            key={h.id}
            ref={isActive ? activeRef : undefined}
            className={cn(
              'block w-full justify-start rounded-none border-l-2 py-0.5 text-left',
              h.level === 1 && 'pl-2',
              h.level === 2 && 'pl-5',
              h.level === 3 && 'pl-8',
              isActive ?
                'border-ring bg-accent font-semibold text-accent-foreground'
              : 'border-transparent text-muted-foreground',
            )}
            onClick={() => onSelect(h.id)}
            size="sm"
            type="button"
            variant="ghost"
          >
            {h.text}
          </Button>
        )
      })}
    </nav>
  )
}
