// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Button } from './button.tsx'

describe(Button, () => {
  it('renders a button element by default', () => {
    render(<Button>Click me</Button>)
    expect(screen.getByRole('button', { name: 'Click me' })).toBeInTheDocument()
  })

  it('applies the default variant class', () => {
    render(<Button data-testid="btn">Default</Button>)
    const el = screen.getByTestId('btn')
    expect(el.className).toContain('bg-primary')
  })

  it('applies the destructive variant class', () => {
    render(
      <Button data-testid="btn" variant="destructive">
        Delete
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('bg-destructive')
  })

  it('applies the outline variant class', () => {
    render(
      <Button data-testid="btn" variant="outline">
        Outline
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('border-input')
  })

  it('applies the ghost variant class', () => {
    render(
      <Button data-testid="btn" variant="ghost">
        Ghost
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('hover:bg-accent')
  })

  it('applies the sm size class', () => {
    render(
      <Button data-testid="btn" size="sm">
        Small
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('h-9')
  })

  it('applies the icon size class', () => {
    render(
      <Button data-testid="btn" size="icon">
        X
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('w-10')
  })

  it('merges extra className via cn', () => {
    render(
      <Button className="mt-4" data-testid="btn">
        Extra
      </Button>,
    )
    expect(screen.getByTestId('btn').className).toContain('mt-4')
  })

  it('is disabled when disabled prop is set', () => {
    render(<Button disabled>Disabled</Button>)
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('renders as a child element when asChild is true', () => {
    render(
      <Button asChild>
        <a href="/go">Link</a>
      </Button>,
    )
    expect(screen.getByRole('link', { name: 'Link' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
