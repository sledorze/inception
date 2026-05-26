import * as Atom from 'effect/unstable/reactivity/Atom'

/**
 * Tracks a derived value from an element on a given DOM event type.
 * Re-runs when elAtom changes; listener torn down via addFinalizer.
 * Mirrors the Atom.windowFocusSignal pattern, parameterised over element + event.
 */
export const fromDomEvent = <V>(
  elAtom: Atom.Atom<HTMLElement | null>,
  type: string,
  read: (el: HTMLElement) => V,
): Atom.Atom<V | null> =>
  Atom.readable<V | null>(get => {
    const el = get(elAtom)
    if (el === null) {
      return null
    }
    const update = () => get.setSelf(read(el))
    el.addEventListener(type, update, { passive: true })
    get.addFinalizer(() => el.removeEventListener(type, update))
    return read(el)
  })

/**
 * Snapshots the top offsets (relative to a scroll container) of all elements
 * matching `selector`, after a RAF so async renderers have time to paint.
 * Re-runs whenever elAtom or trigger changes; pending RAF canceled by addFinalizer.
 */
export const querySelectorOffsets = (
  elAtom: Atom.Atom<HTMLElement | null>,
  selector: string,
  trigger: Atom.Atom<unknown>,
): Atom.Atom<ReadonlyArray<{ id: string; top: number }>> =>
  Atom.readable(get => {
    const el = get(elAtom)
    get(trigger)
    if (el === null) {
      return []
    }
    const raf = requestAnimationFrame(() => {
      const nodes = Array.from(el.querySelectorAll(selector)) as HTMLElement[]
      const tops = nodes.map(h => {
        let top = 0
        // offsetParent is null in spec for detached/fixed elements; some envs return undefined
        let cur: HTMLElement | null | undefined = h
        while (cur !== null && cur !== undefined && cur !== el) {
          top += cur.offsetTop
          cur = cur.offsetParent as HTMLElement | null | undefined
        }
        return { id: h.id, top }
      })
      get.setSelf(tops)
    })
    get.addFinalizer(() => cancelAnimationFrame(raf))
    return []
  })
