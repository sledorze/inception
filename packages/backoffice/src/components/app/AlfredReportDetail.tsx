import { useAtomValue } from '@effect/atom-react'
import Markdown from 'react-markdown'
import { alfredReportDetailView } from '../../atoms.ts'

export function AlfredReportDetail({ name }: { name: string }) {
  const view = useAtomValue(alfredReportDetailView(name))
  if (view._tag === 'Loading') {
    return <p className="px-4 pb-3 text-xs text-muted-foreground">Loading…</p>
  }
  if (view._tag === 'Error') {
    return <p className="px-4 pb-3 text-xs text-destructive">{view.message}</p>
  }
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none bg-muted/30 px-4 pb-3 pt-2 text-sm">
      <Markdown>{view.value.content}</Markdown>
    </div>
  )
}
