import { useAtomRefresh, useAtomValue } from '@effect/atom-react'
import { useNavigate, useParams } from 'react-router'
import { href, paths } from '../../routes.ts'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { SectionHeader } from '@app/design-system/section-header'
import { VirtualList } from '@app/design-system/virtual-list'
import { sessionsAtom, sessionsView } from '../../atoms.ts'
import { SessionDetail } from './SessionDetail.tsx'
import { Patterns } from './Patterns.tsx'

export function Sessions() {
  const view = useAtomValue(sessionsView)
  const refresh = useAtomRefresh(sessionsAtom)
  const sessions = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null
  const loading = view.waiting
  const { sessionId } = useParams()
  const navigate = useNavigate()

  if (sessionId !== undefined) {
    return (
      <Card className="p-6">
        <SessionDetail onBack={() => navigate(paths.observability)} sessionId={sessionId} />
      </Card>
    )
  }

  return (
    <Card className="p-6">
      <SectionHeader
        action={
          <Button
            data-testid="sessions-refresh"
            disabled={loading}
            onClick={refresh}
            size="sm"
            tooltip="Reload sessions"
            tooltipDetail="Fetches all agent sessions and their event counts from the event store."
            type="button"
            variant="secondary"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </Button>
        }
        title="Exchange Viewer"
      />
      <ErrorAlert message={error} />
      {sessions !== null && sessions.length === 0 && <EmptyState message="No sessions yet." />}
      {sessions !== null && (
        <VirtualList
          estimateSize={60}
          getKey={s => s.sessionId}
          items={sessions}
          renderItem={s => (
            <Button
              className="h-auto w-full flex-col items-start gap-0 rounded-none border-0 border-b border-border p-3 text-left text-xs"
              onClick={() => navigate(href.sessionDetail({ sessionId: s.sessionId }))}
              type="button"
              variant="ghost"
            >
              <div className="flex w-full items-center justify-between">
                <span className="font-mono">{s.sessionId.slice(0, 20)}…</span>
                <span className="text-muted-foreground">
                  {s.goalCount} goals · {s.eventCount} events
                </span>
              </div>
              <p className="text-muted-foreground">{s.lastActivity.slice(0, 19)}</p>
            </Button>
          )}
        />
      )}
      <div className="mt-6 border-t border-border pt-4">
        <Patterns />
      </div>
    </Card>
  )
}
