// @vitest-environment happy-dom
import * as Atom from 'effect/unstable/reactivity/Atom'
import * as Registry from 'effect/unstable/reactivity/AtomRegistry'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fromDomEvent, querySelectorOffsets } from './domAtoms.ts'

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

let registry: Registry.AtomRegistry

beforeEach(() => {
  vi.useFakeTimers()
  registry = Registry.make()
})
afterEach(() => {
  registry.dispose()
  vi.useRealTimers()
})

// mount forces the atom's read function to run (same as useAtomMount in React).
// Without it the lazy atom is never evaluated and no DOM listener is attached.
function mount<A>(atom: Atom.Atom<A>): () => void {
  return registry.subscribe(atom, () => {}, { immediate: true })
}

// ---------------------------------------------------------------------------
// fromDomEvent
// ---------------------------------------------------------------------------

describe('fromDomEvent', () => {
  it('returns null when the element atom holds null', () => {
    const elAtom = Atom.make<HTMLElement | null>(null)
    const atom = fromDomEvent(elAtom, 'scroll', el => el.scrollTop)
    mount(atom)
    expect(registry.get(atom)).toBeNull()
  })

  it('returns the initial mapped value when an element is present', () => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollTop', { configurable: true, value: 42 })
    const elAtom = Atom.make<HTMLElement | null>(el)
    const atom = fromDomEvent(elAtom, 'scroll', e => e.scrollTop)
    mount(atom)
    expect(registry.get(atom)).toBe(42)
  })

  it('updates the atom when the DOM event fires', () => {
    const el = document.createElement('div')
    let fakeScrollTop = 0
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => fakeScrollTop })
    const elAtom = Atom.make<HTMLElement | null>(el)
    const atom = fromDomEvent(elAtom, 'scroll', e => e.scrollTop)

    const values: Array<number | null> = []
    const unsub = registry.subscribe(atom, v => values.push(v), { immediate: true })

    fakeScrollTop = 100
    el.dispatchEvent(new Event('scroll'))
    fakeScrollTop = 200
    el.dispatchEvent(new Event('scroll'))

    unsub()
    expect(values).toContain(100)
    expect(values).toContain(200)
  })

  it('updates when the element atom changes from null to an element', () => {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollTop', { configurable: true, value: 7 })
    const elAtom = Atom.make<HTMLElement | null>(null)
    const atom = fromDomEvent(elAtom, 'scroll', e => e.scrollTop)

    const values: Array<number | null> = []
    const unsub = registry.subscribe(atom, v => values.push(v), { immediate: true })

    registry.set(elAtom, el)
    unsub()

    expect(values).toContain(7)
  })

  it('removes the DOM listener when unsubscribed', () => {
    const el = document.createElement('div')
    const spy = vi.spyOn(el, 'removeEventListener')
    const elAtom = Atom.make<HTMLElement | null>(el)
    const atom = fromDomEvent(elAtom, 'scroll', e => e.scrollTop)

    const unsub = mount(atom)
    unsub()
    vi.runAllTimers() // flush async node removal → triggers addFinalizer cleanup

    expect(spy).toHaveBeenCalledWith('scroll', expect.any(Function))
  })
})

// ---------------------------------------------------------------------------
// querySelectorOffsets
// ---------------------------------------------------------------------------

describe('querySelectorOffsets', () => {
  it('returns [] when the element atom holds null', () => {
    const elAtom = Atom.make<HTMLElement | null>(null)
    const trigger = Atom.make(0)
    const atom = querySelectorOffsets(elAtom, 'h2[id]', trigger)
    mount(atom)
    expect(registry.get(atom)).toEqual([])
  })

  it('snapshots matching element ids after the RAF fires', () => {
    const container = document.createElement('div')
    const h1 = document.createElement('h2')
    h1.id = 'intro'
    const h2 = document.createElement('h2')
    h2.id = 'details'
    container.append(h1, h2)

    const elAtom = Atom.make<HTMLElement | null>(container)
    const trigger = Atom.make(0)
    const atom = querySelectorOffsets(elAtom, 'h2[id]', trigger)

    const snapshots: Array<ReadonlyArray<{ id: string; top: number }>> = []
    const unsub = registry.subscribe(atom, v => snapshots.push(v), { immediate: true })

    vi.runAllTimers() // fires the requestAnimationFrame callback
    unsub()

    const ids = snapshots.flatMap(s => s.map(e => e.id))
    expect(ids).toContain('intro')
    expect(ids).toContain('details')
  })

  it('re-snapshots when the trigger atom changes', () => {
    const container = document.createElement('div')
    const h = document.createElement('h2')
    h.id = 'section-a'
    container.appendChild(h)

    const elAtom = Atom.make<HTMLElement | null>(container)
    const trigger = Atom.make(0)
    const atom = querySelectorOffsets(elAtom, 'h2[id]', trigger)

    const unsub = mount(atom)
    vi.runAllTimers() // first RAF

    // add a new heading, bump trigger to force re-snapshot
    const h2 = document.createElement('h2')
    h2.id = 'section-b'
    container.appendChild(h2)
    registry.set(trigger, 1)
    vi.runAllTimers() // second RAF

    unsub()
    const ids = registry.get(atom).map(e => e.id)
    expect(ids).toContain('section-b')
  })

  it('cancels the pending RAF when unsubscribed before it fires', () => {
    const spy = vi.spyOn(globalThis, 'cancelAnimationFrame')
    const container = document.createElement('div')
    const elAtom = Atom.make<HTMLElement | null>(container)
    const trigger = Atom.make(0)
    const atom = querySelectorOffsets(elAtom, 'h2[id]', trigger)

    const unsub = mount(atom)
    unsub()
    vi.runAllTimers() // flush async node removal → addFinalizer cleanup → cancelAnimationFrame

    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
