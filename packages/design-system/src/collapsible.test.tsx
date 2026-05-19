// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible.tsx'

describe(Collapsible, () => {
  it('exports Collapsible, CollapsibleTrigger, and CollapsibleContent', () => {
    expect(Collapsible).toBeDefined()
    expect(CollapsibleTrigger).toBeDefined()
    expect(CollapsibleContent).toBeDefined()
  })

  it('content has data-state="closed" when not open', () => {
    render(
      <Collapsible>
        <CollapsibleTrigger>Toggle</CollapsibleTrigger>
        <CollapsibleContent data-testid="content">Hidden text</CollapsibleContent>
      </Collapsible>,
    )
    expect(screen.getByTestId('content')).toHaveAttribute('data-state', 'closed')
  })

  it('content has data-state="open" after clicking the trigger', async () => {
    render(
      <Collapsible>
        <CollapsibleTrigger data-testid="trigger">Toggle</CollapsibleTrigger>
        <CollapsibleContent data-testid="content">Revealed text</CollapsibleContent>
      </Collapsible>,
    )
    await userEvent.click(screen.getByTestId('trigger'))
    expect(screen.getByTestId('content')).toHaveAttribute('data-state', 'open')
  })

  it('content has data-state="open" when defaultOpen is true', () => {
    render(
      <Collapsible defaultOpen>
        <CollapsibleTrigger>Toggle</CollapsibleTrigger>
        <CollapsibleContent data-testid="content">Always visible</CollapsibleContent>
      </Collapsible>,
    )
    expect(screen.getByTestId('content')).toHaveAttribute('data-state', 'open')
  })
})
