import { useState } from 'react'
import { useAtomRefresh, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { Textarea } from '@app/design-system/textarea'
import {
  approveDocumentEditAtom,
  approveDocumentEditView,
  documentEditsAtom,
  documentEditsView,
  idleCycleAtom,
  idleCycleView,
  rejectDocumentEditAtom,
  rejectDocumentEditView,
} from '../../atoms.ts'

export function WorkingMethodEdits() {
  const listView = useAtomValue(documentEditsView)
  const refresh = useAtomRefresh(documentEditsAtom)
  const approve = useAtomSet(approveDocumentEditAtom)
  const reject = useAtomSet(rejectDocumentEditAtom)
  const triggerIdle = useAtomSet(idleCycleAtom)
  const approveView = useAtomValue(approveDocumentEditView)
  const rejectView = useAtomValue(rejectDocumentEditView)
  const idleView = useAtomValue(idleCycleView)

  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const edits = listView._tag === 'Ready' ? listView.value : []
  const listError = listView._tag === 'Error' ? listView.message : null
  const actionError =
    approveView._tag === 'Error' ? approveView.message
    : rejectView._tag === 'Error' ? rejectView.message
    : null
  const idleMsg = idleView._tag === 'Ready' ? `Idle cycle started (event ${idleView.value?.eventId ?? ''})` : null
  const idleError = idleView._tag === 'Error' ? idleView.message : null
  const waiting = approveView.waiting || rejectView.waiting

  function handleReject(proposalId: string) {
    if (rejectReason) {
      reject([proposalId, rejectReason])
    } else {
      reject([proposalId])
    }
    setRejectingId(null)
    setRejectReason('')
  }

  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Pending Working-Method Edits</h2>
        <div className="flex gap-2">
          <Button
            data-testid="idle-cycle"
            disabled={idleView.waiting}
            onClick={() => triggerIdle(undefined)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {idleView.waiting ? 'Triggering…' : 'Trigger Idle Cycle'}
          </Button>
          <Button data-testid="document-edits-refresh" onClick={refresh} size="sm" type="button" variant="secondary">
            Refresh
          </Button>
        </div>
      </div>

      {edits.length === 0 && <p className="text-sm text-muted-foreground">No pending working-method edits.</p>}

      {edits.map(edit => (
        <Card className="space-y-2 p-3 text-sm" key={edit.contentHash}>
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div>
                <span className="font-medium">Doc:</span>{' '}
                <span className="font-mono text-xs">{edit.payload.docPath}</span>
              </div>
              <div>
                <span className="font-medium">ID:</span> <span className="font-mono text-xs">{edit.contentHash}</span>
              </div>
              <div>
                <span className="font-medium">At:</span> {edit.occurredAt}
              </div>
              <div>
                <span className="font-medium">Rationale:</span> {edit.payload.rationale}
              </div>
              {edit.payload.evidenceCorrelationIds.length > 0 && (
                <div>
                  <span className="font-medium">Evidence:</span>{' '}
                  <span className="font-mono text-xs">{edit.payload.evidenceCorrelationIds.join(', ')}</span>
                </div>
              )}
            </div>
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer font-medium">Proposed content</summary>
            <pre className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap rounded bg-muted p-2 font-mono">
              {edit.payload.content}
            </pre>
          </details>

          {rejectingId === edit.contentHash ?
            <div className="space-y-2">
              <Textarea
                className="text-xs"
                onChange={e => setRejectReason(e.target.value)}
                placeholder="Rejection reason (optional)"
                rows={2}
                value={rejectReason}
              />
              <div className="flex gap-2">
                <Button
                  data-testid={`reject-confirm-${edit.contentHash}`}
                  disabled={waiting}
                  onClick={() => handleReject(edit.contentHash)}
                  size="sm"
                  type="button"
                  variant="destructive"
                >
                  Confirm Reject
                </Button>
                <Button
                  onClick={() => {
                    setRejectingId(null)
                    setRejectReason('')
                  }}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </Button>
              </div>
            </div>
          : <div className="flex gap-2">
              <Button
                data-testid={`approve-${edit.contentHash}`}
                disabled={waiting}
                onClick={() => approve(edit.contentHash)}
                size="sm"
                type="button"
              >
                {approveView.waiting ? 'Approving…' : 'Approve'}
              </Button>
              <Button
                data-testid={`reject-${edit.contentHash}`}
                disabled={waiting}
                onClick={() => setRejectingId(edit.contentHash)}
                size="sm"
                type="button"
                variant="secondary"
              >
                Reject
              </Button>
            </div>
          }
        </Card>
      ))}

      {(actionError ?? listError ?? idleError ?? idleMsg) && (
        <p className="text-sm text-muted-foreground">{actionError ?? listError ?? idleError ?? idleMsg}</p>
      )}
    </Card>
  )
}
