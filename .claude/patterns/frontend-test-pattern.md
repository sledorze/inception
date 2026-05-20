---
when: Writing or modifying a .test.tsx in packages/app, packages/backoffice, or packages/design-system
---

# Frontend component test pattern

## Environment — pragma is required

Every `*.test.tsx` in `packages/app`, `packages/backoffice`, and
`packages/design-system` **must** start with:

```ts
// @vitest-environment happy-dom
```

Why the pragma instead of `environmentMatchGlobs`: `packages/app/src/atoms.ts`
calls `getTenantId()` (→ `localStorage.getItem(...)`) at module-init time (line 34).
`environmentMatchGlobs` sets the environment after vitest resolves the file but
doesn't guarantee it's applied before the test module's top-level code is executed.
The pragma is read before the worker starts, so `localStorage` exists by the time
any import runs. Removing the pragma causes `ReferenceError: localStorage is not
defined` during import, not during a test function.

Pure-function tests (`*.test.ts`) run in Node — add a pragma only when you
genuinely need the DOM for a `.ts` file.

## Setup file

`packages/app/src/setupTests.ts` runs before every test suite (all packages).
It extends `expect` with `@testing-library/jest-dom` matchers and calls
`cleanup()` after each test. No per-file import needed.

## Mock order — always before dynamic import

`vi.mock(...)` calls are hoisted to the top of the module by Vite.
Assign mock functions **before** the dynamic import that pulls in the component:

```ts
const onLogin = vi.fn()

vi.mock('../../hooks/auth.ts', () => ({
  login: (u: string, p: string) => onLogin(u, p),
}))

// dynamic import AFTER all vi.mock() calls
const { Login } = await import('./Login.tsx')
```

Static imports of the component break the hoisting guarantee — always use
`await import(...)`.

## Wrapper for app/ components (atoms + router)

Most app components need `RegistryProvider` (atom runtime) and `MemoryRouter`:

```tsx
import { RegistryProvider } from '@effect/atom-react'
import { MemoryRouter, Route, Routes } from 'react-router'

const renderAt = (path: string) =>
  render(
    <RegistryProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<MyComponent />} path="/my/:param" />
        </Routes>
      </MemoryRouter>
    </RegistryProvider>,
  )
```

## Mocking atoms in backoffice/ components

Backoffice components call `useAtomValue(someView)` and `useAtomRefresh(someAtom)`
directly from `../../atoms.ts`. Mock both layers:

```ts
const mockRefresh = vi.fn()
let mockView: AsyncView<Session[]> = { _tag: 'Loading', waiting: false }

vi.mock('@effect/atom-react', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    RegistryProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useAtomRefresh: () => mockRefresh,
    useAtomValue: () => mockView,
  }
})

// Export empty sentinels — only the identity matters for the mock
vi.mock('../../atoms.ts', () => ({
  sessionsAtom: Symbol('sessionsAtom'),
  sessionsView: Symbol('sessionsView'),
}))
```

Set `mockView` in `beforeEach` to control the scenario per test.

## What to test

Focus on **observable behaviour**, not implementation:

- DOM output: text content, ARIA roles, `data-testid` attributes.
- Interactions: `userEvent.click`, `userEvent.type`, then assert via `screen.findBy*`.
- State transitions: loading → ready → error — controlled via mock return values.
- DO NOT assert on CSS class details (Tailwind tokens change; use `toBeDisabled()`,
  `toHaveAttribute`, ARIA matchers instead).

Exception: design-system **contract tests** may check that expected className
_fragments_ are present — these are testing the variant mapping contract of the
primitive itself, not application styling.

## Data-flow boundary enforced by arch rules

The `no-frontend-component-api-import` dependency-cruiser rule forbids
`components/` from importing `api/` directly. Tests reflect this: always mock
at the `hooks/` or `atoms.ts` boundary, never reach into `api/` from a test.
