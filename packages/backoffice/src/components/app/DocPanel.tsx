import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { useCallback } from 'react'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { docActiveHeading, docScrollEl, docView } from '../../atoms.ts'
import { DocContent } from './DocContent.tsx'
import { DocToc } from './DocToc.tsx'

interface Props {
  name: string
}

export function DocPanel({ name }: Props) {
  const view = useAtomValue(docView(name))
  const activeId = useAtomValue(docActiveHeading(name))
  const setScrollEl = useAtomSet(docScrollEl(name))
  const setActiveHeading = useAtomSet(docActiveHeading(name))

  const loading = view._tag === 'Loading'
  const error = view._tag === 'Error' ? view.message : null
  const doc = view._tag === 'Ready' ? view.value : null

  // Ref callback — feeds the scroll container element into the atom so the
  // scroll listener is set up and torn down by the atom's own lifecycle.
  const contentRef = useCallback(
    (el: HTMLDivElement | null) => {
      setScrollEl(el)
    },
    [setScrollEl],
  )

  // getElementById avoids CSS selector escaping issues (e.g. IDs starting with digits).
  const handleNavigate = useCallback(
    (id: string) => {
      setActiveHeading(id)
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [setActiveHeading],
  )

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
