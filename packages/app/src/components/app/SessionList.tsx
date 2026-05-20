import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { EmptyState } from '@app/design-system/empty-state'
import { ErrorAlert } from '@app/design-system/error-alert'
import { Input } from '@app/design-system/input'
import { cn } from '@app/design-system/utils'
import {
  currentTenantAtom,
  deleteSessionAtom,
  deleteSessionView,
  renameSessionAtom,
  sessionsAtomFamily,
  sessionsView,
} from '../../atoms.ts'

export function SessionList() {
  const currentTenantId = useAtomValue(currentTenantAtom)
  const view = useAtomValue(sessionsView(currentTenantId))
  const refresh = useAtomRefresh(sessionsAtomFamily(currentTenantId))
  const navigate = useNavigate()
  const { sessionId: activeId } = useParams()
  const dispatchDelete = useAtomSet(deleteSessionAtom)
  const deleteState = useAtomValue(deleteSessionView)
  const dispatchRename = useAtomSet(renameSessionAtom)

  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  // Navigate away when the currently open session is deleted.
  useEffect(() => {
    if (deleteState._tag === 'Ready' && activeId !== undefined && deleteState.value.sessionId === activeId) {
      navigate('/')
    }
  }, [deleteState, activeId, navigate])

  const sessions = view._tag === 'Ready' ? view.value : null
  const error = view._tag === 'Error' ? view.message : null
  const loading = view.waiting

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold tracking-tight">Your conversations</h2>
        <div className="flex gap-2">
          <Button
            data-testid="sessions-refresh"
            disabled={loading}
            onClick={refresh}
            size="sm"
            tooltip="Refresh list"
            tooltipDetail="Reloads the conversation list from the server."
            type="button"
            variant="secondary"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </Button>
          <Button
            data-testid="new-conversation"
            onClick={() => navigate(`/sessions/${crypto.randomUUID()}`)}
            size="sm"
            tooltip="New conversation"
            tooltipDetail="Opens a fresh session — Georges has no memory of previous conversations."
            type="button"
          >
            New conversation
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 px-2 py-2 sm:overflow-y-auto">
        <ErrorAlert message={error} />
        {sessions !== null && sessions.length === 0 && <EmptyState message="No conversations yet. Start a new one." />}
        {sessions !== null && sessions.length > 0 && (
          <div className="divide-y divide-border">
            {sessions.map(s => (
              <div
                className={cn('flex w-full items-center border-0', s.sessionId === activeId && 'bg-muted')}
                key={s.sessionId}
              >
                {renamingId === s.sessionId ?
                  <div className="flex flex-1 items-center gap-1 px-3 py-2">
                    <Input
                      autoFocus
                      className="h-7 flex-1 text-xs"
                      data-testid={`rename-input-${s.sessionId}`}
                      onChange={e => setRenameValue(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && renameValue.trim()) {
                          dispatchRename({ sessionId: s.sessionId, title: renameValue.trim() })
                          setRenamingId(null)
                          setRenameValue('')
                        } else if (e.key === 'Escape') {
                          setRenamingId(null)
                          setRenameValue('')
                        }
                      }}
                      placeholder="New title…"
                      value={renameValue}
                    />
                    <Button
                      data-testid={`rename-confirm-${s.sessionId}`}
                      disabled={!renameValue.trim()}
                      onClick={() => {
                        if (renameValue.trim()) {
                          dispatchRename({ sessionId: s.sessionId, title: renameValue.trim() })
                          setRenamingId(null)
                          setRenameValue('')
                        }
                      }}
                      size="sm"
                      type="button"
                    >
                      Save
                    </Button>
                    <Button
                      onClick={() => {
                        setRenamingId(null)
                        setRenameValue('')
                      }}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      ✕
                    </Button>
                  </div>
                : <>
                    <Button
                      aria-current={s.sessionId === activeId ? 'page' : undefined}
                      className={cn(
                        'h-auto flex-1 flex-col items-start gap-0 border-0 p-3 text-left text-xs',
                        s.sessionId === activeId && 'font-semibold',
                      )}
                      data-testid={`session-${s.sessionId}`}
                      onClick={() => navigate(`/sessions/${s.sessionId}`)}
                      type="button"
                      variant="ghost"
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className={s.title ? '' : 'font-mono'}>{s.title ?? `${s.sessionId.slice(0, 20)}…`}</span>
                        <span className="text-muted-foreground">
                          {s.goalCount} goals · {s.eventCount} events
                        </span>
                      </div>
                      <p className="text-muted-foreground">{s.lastActivity.slice(0, 19)}</p>
                    </Button>
                    {confirmId === s.sessionId ?
                      <div className="flex shrink-0 gap-1 px-1">
                        <Button
                          aria-label={`Confirm delete conversation ${s.sessionId}`}
                          className="text-destructive hover:text-destructive"
                          data-testid={`confirm-delete-${s.sessionId}`}
                          onClick={() => {
                            setConfirmId(null)
                            dispatchDelete({ sessionId: s.sessionId })
                          }}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Delete
                        </Button>
                        <Button
                          data-testid={`cancel-delete-${s.sessionId}`}
                          onClick={() => setConfirmId(null)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          Cancel
                        </Button>
                      </div>
                    : <div className="flex shrink-0 gap-1 px-1">
                        <Button
                          aria-label={`Rename conversation ${s.sessionId}`}
                          className="shrink-0 text-muted-foreground"
                          data-testid={`rename-session-${s.sessionId}`}
                          onClick={() => {
                            setRenamingId(s.sessionId)
                            setRenameValue(s.title ?? '')
                          }}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          ✎
                        </Button>
                        <Button
                          aria-label={`Delete conversation ${s.sessionId}`}
                          className="shrink-0 text-muted-foreground hover:text-destructive"
                          data-testid={`delete-session-${s.sessionId}`}
                          onClick={() => setConfirmId(s.sessionId)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          ✕
                        </Button>
                      </div>
                    }
                  </>
                }
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
