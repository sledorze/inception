import { useAtomValue } from '@effect/atom-react'
import Markdown from 'react-markdown'
import { Button } from '@app/design-system/button'
import { todoItemDetailView } from '../../atoms.ts'

export function WorkBoardExpandedRow({ id, title }: { id: string; title: string }) {
  const view = useAtomValue(todoItemDetailView(id))
  const onCopy = () => {
    const body = view._tag === 'Ready' ? (view.value.body ?? '') : ''
    const text = `# ${id} ${title}\n\n${body}`
    void navigator.clipboard.writeText(text)
  }
  return (
    <div className="bg-muted/30 px-4 pb-3 pt-2">
      {view._tag === 'Loading' && <p className="text-xs text-muted-foreground">Loading…</p>}
      {view._tag === 'Error' && <p className="text-xs text-destructive">{view.message}</p>}
      {view._tag === 'Ready' && (
        <div className="prose prose-sm dark:prose-invert max-w-none text-sm">
          {view.value.body !== null && view.value.body !== '' ?
            <Markdown>{view.value.body}</Markdown>
          : <p className="italic text-muted-foreground">No body.</p>}
        </div>
      )}
      <Button className="mt-2" data-testid={`work-copy-${id}`} onClick={onCopy} size="sm" type="button" variant="ghost">
        Copy
      </Button>
    </div>
  )
}
