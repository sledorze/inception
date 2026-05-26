// @vitest-environment happy-dom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../../hooks/admin.ts'

const BASE_SETTINGS: AppSettings = {
  llmApiKey: '',
  llmBaseUrl: 'http://localhost:1234/v1',
  llmLastError: null,
  llmLastGoodUrl: 'http://localhost:1234/v1',
  llmModel: 'test-model',
  sessionMaxTurns: 20,
}

const mockGetSettingsFn = vi.fn<() => Promise<AppSettings>>()
const mockPatchSettingsFn = vi.fn<(updates: Partial<AppSettings>) => Promise<AppSettings>>()

vi.mock('../../hooks/admin.ts', async () => {
  const E = await import('effect/Effect')
  return {
    getSettings: E.promise(() => mockGetSettingsFn()),
    patchSettings: (updates: Partial<AppSettings>) => E.promise(() => mockPatchSettingsFn(updates)),
  }
})

const { LlmStatusWidget } = await import('./LlmStatusWidget.tsx')

describe(LlmStatusWidget, () => {
  beforeEach(() => {
    mockGetSettingsFn.mockReset()
    mockPatchSettingsFn.mockReset()
  })

  it('displays the current LLM URL after initial load', async () => {
    mockGetSettingsFn.mockResolvedValue(BASE_SETTINGS)
    render(<LlmStatusWidget />)
    await waitFor(() => expect(screen.getByText('http://localhost:1234/v1')).toBeInTheDocument())
  })

  it('switches to edit mode when the URL button is clicked', async () => {
    mockGetSettingsFn.mockResolvedValue(BASE_SETTINGS)
    render(<LlmStatusWidget />)
    await waitFor(() => screen.getByText('http://localhost:1234/v1'))
    await userEvent.click(screen.getByRole('button', { name: /http:\/\/localhost:1234\/v1/ }))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument()
  })

  it('returns to view mode when Cancel is clicked without saving', async () => {
    mockGetSettingsFn.mockResolvedValue(BASE_SETTINGS)
    render(<LlmStatusWidget />)
    await waitFor(() => screen.getByText('http://localhost:1234/v1'))
    await userEvent.click(screen.getByRole('button', { name: /http:\/\/localhost:1234\/v1/ }))
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('http://localhost:1234/v1')).toBeInTheDocument()
    expect(mockPatchSettingsFn).not.toHaveBeenCalled()
  })
})
