import { useAtomValue } from '@effect/atom-react'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { docView } from '../../atoms.ts'
import { DocContent } from './DocContent.tsx'
import { DocToc } from './DocToc.tsx'
import { useState } from 'react'

interface Props {
  name: string
}

export function DocPanel({ name }: Props) {
  const view = useAtomValue(docView(name))
  const [activeId, setActiveId] = useState<string | null>(null)

  const loading = view._tag === 'Loading'
  const error = view._tag === 'Error' ? view.message : null
  const doc = view._tag === 'Ready' ? view.value : null

  return (
    <div className="flex gap-4">
      {doc !== null && (
        <aside className="w-48 shrink-0">
          <DocToc activeId={activeId} content={doc.content} onSelect={setActiveId} />
        </aside>
      )}
      <Card className="min-w-0 flex-1 p-6">
        {loading && <EmptyState message="Loading…" />}
        {doc !== null && <DocContent content={doc.content} />}
        <ErrorAlert message={error} />
      </Card>
    </div>
  )
}
