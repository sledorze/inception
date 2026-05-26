import { useState } from 'react'
import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { Input } from '@app/design-system/input'
import { SectionHeader } from '@app/design-system/section-header'
import { definePainTagAtom, painTagsAtom, painTagsView } from '../../atoms.ts'

export function PainTagsPage() {
  const view = useAtomValue(painTagsView)
  const refresh = useAtomRefresh(painTagsAtom)
  const defineTag = useAtomSet(definePainTagAtom)
  const tags = view._tag === 'Ready' ? view.value : []
  const error = view._tag === 'Error' ? view.message : null

  const [tagId, setTagId] = useState('')
  const [name, setName] = useState('')
  const [color, setColor] = useState('#6366f1')
  const [meaning, setMeaning] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (tagId.trim() === '' || name.trim() === '' || meaning.trim() === '') {
      return
    }
    defineTag({ color, meaning, name, tagId })
    setTagId('')
    setName('')
    setColor('#6366f1')
    setMeaning('')
  }

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <SectionHeader
          action={
            <Button
              data-testid="pain-tags-refresh"
              onClick={refresh}
              size="sm"
              tooltip="Reload tags"
              tooltipDetail="Fetches the latest PAIN tag definitions."
              type="button"
              variant="secondary"
            >
              Refresh
            </Button>
          }
          title="PAIN Tags"
        />
        {tags.length === 0 && <EmptyState message="No tags defined yet." />}
        {tags.length > 0 && (
          <ul className="divide-y divide-border">
            {tags.map(tag => (
              <li key={tag.tagId} className="flex items-center gap-3 py-3 text-sm">
                <span className="rounded-sm bg-secondary px-1.5 font-mono text-xs text-secondary-foreground">
                  {tag.color}
                </span>
                <span className="font-mono text-xs text-muted-foreground">{tag.tagId}</span>
                <span className="font-medium">{tag.name}</span>
                <span className="flex-1 text-muted-foreground">{tag.meaning}</span>
              </li>
            ))}
          </ul>
        )}
        <ErrorAlert message={error} />
      </Card>

      <Card className="p-6">
        <SectionHeader title="Define New Tag" />
        <form className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2" onSubmit={handleSubmit}>
          <Input placeholder="Tag ID (e.g. dx-perf)" value={tagId} onChange={e => setTagId(e.target.value)} />
          <Input placeholder="Name (e.g. Performance)" value={name} onChange={e => setName(e.target.value)} />
          <Input
            placeholder="Meaning (e.g. Affects runtime performance)"
            value={meaning}
            onChange={e => setMeaning(e.target.value)}
            className="sm:col-span-2"
          />
          <div className="flex items-center gap-2">
            <label className="shrink-0 text-sm text-muted-foreground" htmlFor="tag-color">
              Color (hex)
            </label>
            <Input id="tag-color" placeholder="#6366f1" value={color} onChange={e => setColor(e.target.value)} />
          </div>
          <div className="flex justify-end sm:col-span-2">
            <Button data-testid="define-tag-submit" type="submit" variant="default">
              Define Tag
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
