import { useState } from 'react'
import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { alfredReportsAtom, alfredReportsView } from '../../atoms.ts'
import type { AlfredReportSummary } from '../../atoms.ts'
import { AlfredReportDetail } from './AlfredReportDetail.tsx'

export function AlfredReports() {
  const view = useAtomValue(alfredReportsView)
  const refresh = useAtomRefresh(alfredReportsAtom)
  const [expanded, setExpanded] = useState<string | null>(null)
  const reports = view._tag === 'Ready' ? view.value : []

  return (
    <Card className="p-6">
      <SectionHeader
        action={
          <Button
            data-testid="alfred-reports-refresh"
            onClick={refresh}
            size="sm"
            tooltip="Reload Alfred reports"
            type="button"
            variant="secondary"
          >
            Refresh
          </Button>
        }
        title="Alfred Reports"
      />
      <p className="mb-3 text-xs text-muted-foreground">
        Analysis summaries published by Alfred via <code>generate-report</code>. Click a row to expand.
      </p>
      {view._tag === 'Loading' && <p className="text-xs text-muted-foreground">Loading…</p>}
      {view._tag === 'Ready' && reports.length === 0 && (
        <EmptyState message="No reports yet — trigger an Alfred analysis to generate one." />
      )}
      {reports.map((r: AlfredReportSummary) => (
        <div className="border-b border-border" key={r.ref}>
          <Button
            className="flex h-auto w-full justify-between rounded-none border-0 px-0 py-3 text-left text-sm"
            data-testid={`alfred-report-row-${r.name}`}
            onClick={() => setExpanded(expanded === r.name ? null : r.name)}
            type="button"
            variant="ghost"
          >
            <span className="font-mono font-medium">{r.name}</span>
            <span className="text-muted-foreground">{expanded === r.name ? '▲' : '▼'}</span>
          </Button>
          {expanded === r.name && <AlfredReportDetail name={r.name} />}
        </div>
      ))}
      <ErrorAlert message={view._tag === 'Error' ? view.message : null} />
    </Card>
  )
}
