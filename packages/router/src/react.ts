import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import * as Effect from 'effect/Effect'
import type { Biparser } from './parser.ts'
import { toPath } from './print.ts'

/**
 * Decodes the current URL (pathname + search) through the given Biparser and
 * returns a tuple of [current value, patch setter].
 *
 * - On decode failure: logs the ParseError message to the console and falls back
 *   to `defaults`. Never throws, never silently widens to an arbitrary string.
 * - On patch: merges the patch into the current value, re-encodes to a URL, and
 *   calls navigate(..., { replace: true }) so the back button pops to the previous
 *   *route*, not through every filter toggle.
 * - Default omission: set a key to `undefined` (or use Schema.optional) to strip
 *   it from the URL when it equals the default.
 */
export function useRouteMatch<A extends Record<string, unknown>>(
  parser: Biparser<A>,
  defaults: A,
): readonly [A, (patch: Partial<A>) => void] {
  const location = useLocation()
  const navigate = useNavigate()

  const segments = location.pathname.split('/').filter(Boolean)

  let current: A
  try {
    const [val, remaining] = Effect.runSync(parser.parse(segments, location.search))
    if (remaining.length > 0) {
      console.warn(`[router] Trailing segments after parse: "${remaining.join('/')}"`)
    }
    current = { ...defaults, ...val }
  } catch (error: unknown) {
    console.error('[router] Route decode error:', error instanceof Error ? error.message : String(error))
    current = defaults
  }

  const setPatch = useCallback(
    (patch: Partial<A>) => {
      // Merge patch; keys matching their default become undefined so the schema
      // encoding (Schema.optional) omits them from the URL query string.
      const next = { ...current } as Record<string, unknown>
      for (const k of Object.keys(patch)) {
        const v = (patch as Record<string, unknown>)[k]
        next[k] = v === (defaults as Record<string, unknown>)[k] ? undefined : v
      }
      navigate(toPath(parser, next as A), { replace: true })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigate, JSON.stringify(current)],
  )

  return [current, setPatch] as const
}
