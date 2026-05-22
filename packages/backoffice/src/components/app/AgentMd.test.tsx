// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AgentMd } from './AgentMd.tsx'

describe(AgentMd, () => {
  it('renders the section header and a Load button on initial mount (no fetch yet)', () => {
    render(<AgentMd />)
    expect(screen.getByText('agent.md Amendment')).toBeInTheDocument()
    expect(screen.getByTestId('agentmd-load')).toBeInTheDocument()
    // Until Load is clicked, no textarea is shown
    expect(screen.queryByTestId('agentmd-content')).not.toBeInTheDocument()
  })
})
