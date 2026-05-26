import { useAtomValue } from '@effect/atom-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { docView } from '../../atoms.ts'
import { DocContent } from './DocContent.tsx'
import { DocToc } from './DocToc.tsx'

interface Props {
  name: string
}

export function DocPanel({ name }: Props) {
  const view = useAtomValue(docView(name))
  const contentRef = useRef<HTMLDivElement>(null)
  const [activeId, setActiveId] = useState<string | null>(null)

  const loading = view._tag === 'Loading'
  const error = view._tag === 'Error' ? view.message : null
  const doc = view._tag === 'Ready' ? view.value : null

  // Track which section is active: last heading whose top is above the 25% mark of the
  // scrollable content div. Heading offsets are snapshotted once after render so the
  // scroll handler only reads el.scrollTop — no getBoundingClientRect on every frame.
  useEffect(() => {
    const el = contentRef.current
    if (!el || !doc) {
      return
    }

    // Accumulate offsetTop relative to the scroll container (el).
    const relativeTop = (h: HTMLElement) => {
      let top = 0
      let cur: HTMLElement | null = h
      while (cur !== null && cur !== el) {
        top += cur.offsetTop
        cur = cur.offsetParent as HTMLElement | null
      }
      return top
    }

    let tops: Array<{ id: string; top: number }> = []

    const updateActive = () => {
      if (tops.length === 0) {
        return
      }
      const threshold = el.scrollTop + el.clientHeight * 0.25
      let active = tops[0]!.id
      for (const entry of tops) {
        if (entry.top <= threshold) {
          active = entry.id
        } else {
          break
        }
      }
      setActiveId(active)
    }

    // Snapshot after layout settles (headings painted by react-markdown).
    const raf = requestAnimationFrame(() => {
      const nodes = Array.from(el.querySelectorAll('h1[id],h2[id],h3[id],h4[id]')) as HTMLElement[]
      tops = nodes.map(h => ({ id: h.id, top: relativeTop(h) }))
      updateActive()
    })

    el.addEventListener('scroll', updateActive, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', updateActive)
    }
  }, [doc])

  // getElementById avoids CSS selector escaping issues (e.g. IDs starting with digits).
  const handleNavigate = useCallback((id: string) => {
    setActiveId(id)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  return (
    <div className="flex h-[calc(100dvh-9rem)] gap-4">
      {doc !== null && (
        <aside className="w-48 shrink-0 overflow-y-auto">
          <DocToc activeId={activeId} content={doc.content} onSelect={handleNavigate} />
        </aside>
      )}
      <Card className="min-w-0 flex-1 overflow-y-auto p-6" ref={contentRef}>
        {loading && <EmptyState message="Loading…" />}
        {doc !== null && <DocContent content={doc.content} />}
        <ErrorAlert message={error} />
      </Card>
    </div>
  )
}
