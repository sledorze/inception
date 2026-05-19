// @vitest-environment happy-dom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockLogin = vi.fn<(u: string, p: string) => Promise<{ tenantIds: string[]; token: string }>>()
const mockSetToken = vi.fn<(t: string) => void>()
const mockSwitchTenant = vi.fn<(id: string) => void>()

vi.mock('../../hooks/auth.ts', () => ({
  login: (u: string, p: string) => mockLogin(u, p),
  setToken: (t: string) => mockSetToken(t),
  switchTenant: (id: string) => mockSwitchTenant(id),
}))

const { Login } = await import('./Login.tsx')

describe(Login, () => {
  const onSuccess = vi.fn<() => void>()

  beforeEach(() => {
    mockLogin.mockReset()
    mockSetToken.mockReset()
    mockSwitchTenant.mockReset()
    onSuccess.mockReset()
  })

  it('renders username, password, and submit fields', () => {
    render(<Login onSuccess={onSuccess} />)
    expect(screen.getByTestId('login-username')).toBeInTheDocument()
    expect(screen.getByTestId('login-password')).toBeInTheDocument()
    expect(screen.getByTestId('login-submit')).toBeInTheDocument()
  })

  it('does not call login when fields are empty', async () => {
    render(<Login onSuccess={onSuccess} />)
    await userEvent.click(screen.getByTestId('login-submit'))
    expect(mockLogin).not.toHaveBeenCalled()
  })

  it('calls login with username and password on submit', async () => {
    mockLogin.mockResolvedValue({ tenantIds: ['t1'], token: 'tok' })
    render(<Login onSuccess={onSuccess} />)
    await userEvent.type(screen.getByTestId('login-username'), 'alice')
    await userEvent.type(screen.getByTestId('login-password'), 'secret')
    await userEvent.click(screen.getByTestId('login-submit'))
    expect(mockLogin).toHaveBeenCalledWith('alice', 'secret')
  })

  it('calls setToken and onSuccess after a successful login', async () => {
    mockLogin.mockResolvedValue({ tenantIds: ['acme'], token: 'jwt123' })
    render(<Login onSuccess={onSuccess} />)
    await userEvent.type(screen.getByTestId('login-username'), 'bob')
    await userEvent.type(screen.getByTestId('login-password'), 'pass')
    await userEvent.click(screen.getByTestId('login-submit'))
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith())
    expect(mockSetToken).toHaveBeenCalledWith('jwt123')
    expect(mockSwitchTenant).toHaveBeenCalledWith('acme')
  })

  it('shows an error message when login fails', async () => {
    mockLogin.mockRejectedValue(new Error('Invalid credentials'))
    render(<Login onSuccess={onSuccess} />)
    await userEvent.type(screen.getByTestId('login-username'), 'bob')
    await userEvent.type(screen.getByTestId('login-password'), 'wrong')
    await userEvent.click(screen.getByTestId('login-submit'))
    expect(await screen.findByText(/Invalid credentials/)).toBeInTheDocument()
  })

  it('disables the submit button while the login is in-flight', async () => {
    let resolve: (r: { tenantIds: string[]; token: string }) => void = () => {}
    mockLogin.mockReturnValue(
      new Promise(res => {
        resolve = res
      }),
    )
    render(<Login onSuccess={onSuccess} />)
    await userEvent.type(screen.getByTestId('login-username'), 'carol')
    await userEvent.type(screen.getByTestId('login-password'), 'pw')
    await userEvent.click(screen.getByTestId('login-submit'))
    expect(await screen.findByText('Signing in…')).toBeInTheDocument()
    expect(screen.getByTestId('login-submit')).toBeDisabled()
    resolve({ tenantIds: [], token: 't' })
  })
})
