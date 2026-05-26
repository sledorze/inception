import { useState } from 'react'
import Markdown from 'react-markdown'
import type { PainItem, PainTag } from '../../atoms.ts'

interface Props {
  item: PainItem
  resolvedTags?: readonly PainTag[]
}

const inlineP = ({ children }: { children?: React.ReactNode }) => <>{children}</>

export function PainItemRow({ item, resolvedTags = [] }: Props) {
  const [expanded, setExpanded] = useState(false)
  const hasDetail = item.symptom !== undefined || item.candidateFix !== undefined

  return (
    <div className="border-b border-border py-3 text-sm">
      <div
        className={hasDetail ? 'flex cursor-pointer items-start gap-2' : 'flex items-start gap-2'}
        onClick={() => {
          if (hasDetail) {
            setExpanded(e => !e)
          }
        }}
        aria-expanded={hasDetail ? expanded : undefined}
        role={hasDetail ? 'button' : undefined}
        tabIndex={hasDetail ? 0 : undefined}
        onKeyDown={e => {
          if (hasDetail && (e.key === 'Enter' || e.key === ' ')) {
            setExpanded(x => !x)
          }
        }}
      >
        {hasDetail && <span className="mt-0.5 shrink-0 text-muted-foreground">{expanded ? '▾' : '▸'}</span>}
        <span className="w-48 shrink-0 font-mono font-medium">{item.id}</span>
        <span className="flex-1">
          <Markdown components={{ p: inlineP }}>{item.title}</Markdown>
        </span>
        {resolvedTags.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {resolvedTags.map(tag => (
              <span
                key={tag.tagId}
                className="rounded-sm bg-secondary px-1.5 text-xs text-secondary-foreground"
                title={tag.meaning}
              >
                {tag.name}
              </span>
            ))}
          </span>
        )}
        <span className="shrink-0 rounded-sm bg-secondary px-1.5 text-xs text-secondary-foreground">
          {item.severity}
        </span>
        {item.openedBy !== undefined && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.openedBy}</span>
        )}
      </div>

      {expanded && (
        <div className="ml-5 mt-2 space-y-2 rounded-md border border-border bg-muted/40 p-3 text-xs">
          {item.symptom !== undefined && (
            <div>
              <span className="font-semibold text-foreground">Symptom</span>
              <p className="mt-0.5 text-muted-foreground">{item.symptom}</p>
            </div>
          )}
          {item.candidateFix !== undefined && (
            <div>
              <span className="font-semibold text-foreground">Candidate fix</span>
              <p className="mt-0.5 text-muted-foreground">{item.candidateFix}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
