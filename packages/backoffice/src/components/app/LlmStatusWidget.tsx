import { useEffect, useRef, useState } from 'react'
import * as Effect from 'effect/Effect'
import { Button } from '@app/design-system/button'
import { Input } from '@app/design-system/input'
import { cn } from '@app/design-system/utils'
import type { AppSettings } from '../../hooks/admin.ts'
import { getSettings, patchSettings } from '../../hooks/admin.ts'

const POLL_MS = 20_000

type Status = 'ok' | 'unreachable' | 'unknown'

const dotCls: Record<Status, string> = {
  ok: 'bg-green-500',
  unknown: 'bg-yellow-400',
  unreachable: 'bg-red-500',
}

export function LlmStatusWidget() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    try {
      const s = await Effect.runPromise(getSettings)
      setSettings(s)
    } catch {
      // silently ignore poll failures — status stays stale
    }
  }

  useEffect(() => {
    void load()
    const id = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (editing) {
      inputRef.current?.select()
    }
  }, [editing])

  const beginEdit = () => {
    setDraft(settings?.llmBaseUrl ?? '')
    setEditing(true)
  }

  const cancelEdit = () => setEditing(false)

  const save = async () => {
    setSaving(true)
    try {
      const updated = await Effect.runPromise(patchSettings({ llmBaseUrl: draft }))
      setSettings(updated)
      setEditing(false)
    } catch {
      // keep editing open so user can retry
    } finally {
      setSaving(false)
    }
  }

  const restoreLastGood = async () => {
    if (!settings?.llmLastGoodUrl) {
      return
    }
    setSaving(true)
    try {
      const updated = await Effect.runPromise(patchSettings({ llmBaseUrl: settings.llmLastGoodUrl }))
      setSettings(updated)
    } catch {
      // ignore — user can retry
    } finally {
      setSaving(false)
    }
  }

  const status: Status =
    settings === null ? 'unknown'
    : settings.llmLastError !== null ? 'unreachable'
    : settings.llmBaseUrl !== '' ? 'ok'
    : 'unknown'

  const displayUrl = settings?.llmBaseUrl ?? '…'

  return (
    <div className="mt-auto border-t border-border px-3 py-3 text-xs">
      <div className="mb-1 flex items-center gap-1.5">
        <span className={cn('inline-block size-2 shrink-0 rounded-full', dotCls[status])} />
        <span className="font-medium text-muted-foreground">LLM</span>
      </div>
      {editing ?
        <div className="space-y-1">
          <Input
            ref={inputRef}
            className="h-6 px-1 font-mono text-[11px]"
            disabled={saving}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                void save()
              }
              if (e.key === 'Escape') {
                cancelEdit()
              }
            }}
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
          />
          <div className="flex gap-1">
            <Button disabled={saving} onClick={() => void save()} size="sm" type="button" variant="default">
              {saving ? '…' : 'Save'}
            </Button>
            <Button disabled={saving} onClick={cancelEdit} size="sm" type="button" variant="ghost">
              Cancel
            </Button>
          </div>
        </div>
      : <Button
          className="block h-auto w-full justify-start truncate px-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
          onClick={beginEdit}
          title={`Click to edit — ${displayUrl}`}
          type="button"
          variant="ghost"
        >
          {displayUrl}
        </Button>
      }
      {!editing && settings?.llmLastError && (
        <p className="mt-1 truncate text-destructive" title={settings.llmLastError}>
          {settings.llmLastError}
        </p>
      )}
      {!editing && settings?.llmLastGoodUrl && settings.llmLastGoodUrl !== settings.llmBaseUrl && (
        <Button
          className="mt-1 h-auto px-0 text-muted-foreground underline hover:text-foreground"
          disabled={saving}
          onClick={() => void restoreLastGood()}
          type="button"
          variant="ghost"
        >
          Restore last good
        </Button>
      )}
    </div>
  )
}
