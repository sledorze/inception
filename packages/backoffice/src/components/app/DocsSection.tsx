import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import { Button } from '@app/design-system/button'
import { SectionHeader } from '@app/design-system/section-header'
import { docView } from '../../atoms.ts'
import { DocPanel } from './DocPanel.tsx'

const DOCS = [
  { label: 'SPEC', name: 'spec' },
  { label: 'SPEC Nav', name: 'spec-nav' },
  { label: 'Experts', name: 'experts' },
  { label: 'Meta Loops', name: 'meta-loops' },
  { label: 'Formal Primer', name: 'formal-primer' },
] as const

type DocName = (typeof DOCS)[number]['name']

// Subscribes to all doc family atoms so they warm in the background on mount.
// Atom.family caches per key — subsequent tab switches are instant (no re-fetch).
function DocPrefetch() {
  useAtomValue(docView('spec'))
  useAtomValue(docView('spec-nav'))
  useAtomValue(docView('experts'))
  useAtomValue(docView('meta-loops'))
  useAtomValue(docView('formal-primer'))
  return null
}

export function DocsSection() {
  const [active, setActive] = useState<DocName>('spec')

  return (
    <div className="space-y-4">
      <DocPrefetch />
      <SectionHeader title="Docs" />
      <nav aria-label="Documents" className="flex flex-wrap gap-1">
        {DOCS.map(d => (
          <Button
            key={d.name}
            onClick={() => setActive(d.name)}
            size="sm"
            type="button"
            variant={active === d.name ? 'secondary' : 'ghost'}
          >
            {d.label}
          </Button>
        ))}
      </nav>
      <DocPanel name={active} />
    </div>
  )
}
