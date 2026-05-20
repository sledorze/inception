// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Textarea } from './textarea.tsx'

describe(Textarea, () => {
  it('renders a textarea element', () => {
    render(<Textarea data-testid="ta" />)
    expect(screen.getByTestId('ta').tagName).toBe('TEXTAREA')
  })

  it('is disabled when disabled prop is set', () => {
    render(<Textarea data-testid="ta" disabled />)
    expect(screen.getByTestId('ta')).toBeDisabled()
  })

  it('applies the border-input base class', () => {
    render(<Textarea data-testid="ta" />)
    expect(screen.getByTestId('ta').className).toContain('border-input')
  })

  it('merges extra className', () => {
    render(<Textarea className="h-32" data-testid="ta" />)
    expect(screen.getByTestId('ta').className).toContain('h-32')
  })

  it('forwards placeholder', () => {
    render(<Textarea data-testid="ta" placeholder="Type here…" />)
    expect(screen.getByTestId('ta')).toHaveAttribute('placeholder', 'Type here…')
  })
})
