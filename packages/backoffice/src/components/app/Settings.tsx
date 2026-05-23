import { useState } from 'react'
import * as Effect from 'effect/Effect'
import { Button } from '@app/design-system/button'
import { Card } from '@app/design-system/card'
import { Input } from '@app/design-system/input'
import { Select } from '@app/design-system/select'
import type { AppSettings } from '../../hooks/admin.ts'
import { getLmStudioModels, getSettings, patchSettings } from '../../hooks/admin.ts'

export function Settings() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [draft, setDraft] = useState<Partial<AppSettings>>({})
  const [models, setModels] = useState<readonly string[] | null>(null)
  const [browsing, setBrowsing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    setError(null)
    try {
      const s = await Effect.runPromise(getSettings)
      setSettings(s)
      setDraft({
        llmApiKey: s.llmApiKey,
        llmBaseUrl: s.llmBaseUrl,
        llmModel: s.llmModel,
        sessionMaxTurns: s.sessionMaxTurns,
      })
    } catch (err: unknown) {
      setError(String(err))
    }
  }

  const browseModels = async () => {
    setBrowsing(true)
    setError(null)
    try {
      const result = await Effect.runPromise(getLmStudioModels)
      setModels(result.models)
    } catch (err: unknown) {
      setError(String(err))
      setModels([])
    } finally {
      setBrowsing(false)
    }
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const updated = await Effect.runPromise(patchSettings(draft))
      setSettings(updated)
      setDraft({
        llmApiKey: updated.llmApiKey,
        llmBaseUrl: updated.llmBaseUrl,
        llmModel: updated.llmModel,
        sessionMaxTurns: updated.sessionMaxTurns,
      })
    } catch (err: unknown) {
      setError(String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
        <h2 className="text-base font-semibold tracking-tight">Runtime Settings</h2>
        <Button data-testid="settings-load" onClick={load} size="sm" type="button" variant="secondary">
          Load
        </Button>
      </div>

      {settings && (
        <div className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground" htmlFor="llm-base-url">
              LLM Base URL
            </label>
            <Input
              className="font-mono"
              id="llm-base-url"
              onChange={e => setDraft(d => ({ ...d, llmBaseUrl: e.target.value }))}
              type="text"
              value={draft.llmBaseUrl ?? settings.llmBaseUrl}
            />
            <p className="text-xs text-muted-foreground">Takes effect on next request</p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground" htmlFor="llm-api-key">
              LLM API Key
            </label>
            <Input
              autoComplete="off"
              className="font-mono"
              data-testid="llm-api-key"
              id="llm-api-key"
              onChange={e => setDraft(d => ({ ...d, llmApiKey: e.target.value }))}
              placeholder="(blank if your endpoint requires no auth)"
              type="password"
              value={draft.llmApiKey ?? settings.llmApiKey}
            />
            <p className="text-xs text-muted-foreground">
              Sent as <code>Authorization: Bearer …</code>. Required by LMStudio 0.3.30+ and OpenAI. Takes effect on
              next server restart.
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <label
                  className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
                  htmlFor="llm-model"
                >
                  LLM Model
                </label>
                {models !== null && models.length > 0 ?
                  <Select
                    className="font-mono"
                    data-testid="llm-model-select"
                    id="llm-model"
                    onChange={e => setDraft(d => ({ ...d, llmModel: e.target.value }))}
                    value={draft.llmModel ?? settings.llmModel}
                  >
                    {/* Include the current value as an option even if not in the live list — avoids dropping a saved value the server can't currently see. */}
                    {!models.includes(draft.llmModel ?? settings.llmModel) && (
                      <option value={draft.llmModel ?? settings.llmModel}>
                        {draft.llmModel ?? settings.llmModel} (saved)
                      </option>
                    )}
                    {models.map(m => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                : <Input
                    className="font-mono"
                    data-testid="llm-model-input"
                    id="llm-model"
                    onChange={e => setDraft(d => ({ ...d, llmModel: e.target.value }))}
                    type="text"
                    value={draft.llmModel ?? settings.llmModel}
                  />
                }
              </div>
              <Button
                data-testid="llm-model-browse"
                disabled={browsing}
                onClick={browseModels}
                size="sm"
                type="button"
                variant="secondary"
              >
                {browsing ? 'Loading…' : 'Browse'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {models === null ?
                'Click Browse to load models from the configured base URL.'
              : models.length === 0 ?
                'No models reachable — using free-text input. Check the LLM Base URL above.'
              : `${String(models.length)} model(s) loaded. Takes effect on next server restart.`}
            </p>
          </div>

          <div className="space-y-1">
            <label
              className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
              htmlFor="session-max-turns"
            >
              Session Max Turns
            </label>
            <Input
              id="session-max-turns"
              min={1}
              onChange={e => setDraft(d => ({ ...d, sessionMaxTurns: parseInt(e.target.value, 10) || 1 }))}
              type="number"
              value={draft.sessionMaxTurns ?? settings.sessionMaxTurns}
            />
            <p className="text-xs text-muted-foreground">Takes effect on next request</p>
          </div>

          <Button data-testid="settings-save" disabled={saving} onClick={save} size="sm" type="button">
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
    </Card>
  )
}
