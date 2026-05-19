// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Input } from './input.tsx'

describe(Input, () => {
  it('renders an input element', () => {
    render(<Input data-testid="inp" />)
    expect(screen.getByTestId('inp').tagName).toBe('INPUT')
  })

  it('forwards the type prop', () => {
    render(<Input data-testid="inp" type="password" />)
    expect(screen.getByTestId('inp')).toHaveAttribute('type', 'password')
  })

  it('is disabled when disabled prop is set', () => {
    render(<Input data-testid="inp" disabled />)
    expect(screen.getByTestId('inp')).toBeDisabled()
  })

  it('calls onChange with the typed value', async () => {
    const onChange = vi.fn<(e: React.ChangeEvent<HTMLInputElement>) => void>()
    render(<Input data-testid="inp" value="" onChange={onChange} />)
    await userEvent.type(screen.getByTestId('inp'), 'hi')
    expect(onChange).toHaveBeenCalledWith(expect.any(Object))
  })

  it('applies the border-input base class', () => {
    render(<Input data-testid="inp" />)
    expect(screen.getByTestId('inp').className).toContain('border-input')
  })

  it('merges extra className', () => {
    render(<Input className="w-40" data-testid="inp" />)
    expect(screen.getByTestId('inp').className).toContain('w-40')
  })
})
