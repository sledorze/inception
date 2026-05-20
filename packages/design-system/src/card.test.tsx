// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Card } from './card.tsx'

describe(Card, () => {
  it('renders a div', () => {
    render(<Card data-testid="card">content</Card>)
    expect(screen.getByTestId('card').tagName).toBe('DIV')
  })

  it('applies bg-card token class', () => {
    render(<Card data-testid="card">content</Card>)
    expect(screen.getByTestId('card').className).toContain('bg-card')
  })

  it('merges extra className', () => {
    render(
      <Card className="p-6" data-testid="card">
        content
      </Card>,
    )
    expect(screen.getByTestId('card').className).toContain('p-6')
  })

  it('forwards children', () => {
    render(<Card data-testid="card">hello</Card>)
    expect(screen.getByTestId('card')).toHaveTextContent('hello')
  })
})
