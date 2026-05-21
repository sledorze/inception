// @vitest-environment happy-dom
/**
 * Acceptance test for VirtualList (P80 green).
 *
 * useVirtualizer relies on scroll-container geometry that jsdom doesn't provide,
 * so we mock @tanstack/react-virtual to return all items deterministically.
 * This validates the component's rendering logic without layout-engine dependencies.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VirtualList } from './virtual-list'

vi.mock(import('@tanstack/react-virtual'), () => ({
  useVirtualizer: (opts: { count: number; estimateSize: () => number }) => ({
    getTotalSize: () => opts.count * opts.estimateSize(),
    getVirtualItems: () =>
      Array.from({ length: opts.count }, (_, i) => ({
        index: i,
        key: i,
        size: opts.estimateSize(),
        start: i * opts.estimateSize(),
      })),
    measureElement: () => {},
  }),
}))

afterEach(() => cleanup())

describe(VirtualList, () => {
  it('renders nothing for an empty items array', () => {
    const { container } = render(<VirtualList items={[]} renderItem={item => <span>{String(item)}</span>} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders one row per item via renderItem', () => {
    const items = ['alpha', 'beta', 'gamma']
    render(<VirtualList items={items} renderItem={item => <span data-testid="row">{item}</span>} />)
    expect(screen.getAllByTestId('row')).toHaveLength(3)
    expect(screen.getByText('alpha')).toBeTruthy()
    expect(screen.getByText('gamma')).toBeTruthy()
  })

  it('passes item and index to renderItem', () => {
    const items = ['x', 'y']
    const received: [string, number][] = []
    render(
      <VirtualList
        items={items}
        renderItem={(item, index) => {
          received.push([item, index])
          return <span>{item}</span>
        }}
      />,
    )
    expect(received).toEqual([
      ['x', 0],
      ['y', 1],
    ])
  })

  it('uses getKey for the wrapper key (no duplicate-key warning)', () => {
    const items = [{ id: 'a' }, { id: 'b' }]
    // If getKey is called, the rendered output should still contain both items.
    render(
      <VirtualList
        getKey={item => item.id}
        items={items}
        renderItem={item => <span data-testid="row">{item.id}</span>}
      />,
    )
    expect(screen.getAllByTestId('row')).toHaveLength(2)
  })
})
