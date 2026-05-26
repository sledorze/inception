# Frontend routes — Biparser DSL (`@app/router`)

## When to use

Use `@app/router` whenever a view needs:

- Filter / sort / pagination state that survives back/forward navigation and reload
- Typed outbound links (`href.x(value)` instead of template strings)
- Typed inbound params decoded through a Schema with a real error on invalid input

Do NOT use it for hash fragments or ephemeral UI state that should not appear in the URL.

## The Biparser model

Each route is a `Biparser<A>` — a single value that owns both directions:

- **parse** (URL → typed value): segments + querystring → `Effect<ParseResult<A>, ParseError>`
- **print** (typed value → URL): value → Effect that builds path segments + URLSearchParams

Round-trip is symmetric: `parse(toPath(route, v))` yields `v`. This is the same model as foldkit's route DSL (`foldkit/dist/route/parser.d.ts`). We do NOT depend on foldkit (it's a whole framework); we borrow only the shape.

## Combinators

```ts
import { pipe } from 'effect'
import { literal, slash, string, int, query, toPath } from '@app/router'

// /workflows/runs/:runId
const detail = pipe(literal('workflows'), slash(literal('runs')), slash(string('runId')))

// /workflows/runs?status=failed&order=newest
const index = pipe(literal('workflows'), slash(literal('runs')), query(RunsFilterSchema))
```

`query(schema)` produces a `TerminalParser` — `slash` after it is a **compile-time error**
(the branded `__terminal` property prevents it).

## Adding a new route — three steps

1. Define the `Biparser` in `packages/backoffice/src/routes.ts`:
   ```ts
   export const myRoute = pipe(literal('things'), slash(string('id')), query(MyFilterSchema))
   ```
2. Add to `paths` (for `<Route path=...>`) and `href` (typed URL builder):
   ```ts
   export const paths = { ..., myRoute: '/things/:id' }
   export const href  = { ..., myRoute: (p: MyFilter & { id: string }) => toPath(myRoute, p) }
   ```
3. Consume in the component:
   ```ts
   const [params, setParams] = useRouteMatch(myRoute, defaults)
   // outbound link:
   <Link to={href.myRoute({ id, status: 'active' })} />
   ```

## Query schemas

Co-locate the schema with the route in `routes.ts`. Use `Schema.optional` for every key that has a URL-omissible default:

```ts
const MyFilterSchema = Schema.Struct({
  status: Schema.optional(Schema.Literals(['active', 'archived'])),
})
```

**Default omission**: when calling `setParams({ status: undefined })`, the `useRouteMatch` setter strips keys matching their default before printing. The schema's optional encoding then omits the key from the URL, keeping links clean.

## Failure semantics

- `parse` failure (bad URL params): `ParseError` is thrown by `Effect.runSync`. The `useRouteMatch` hook catches it, logs the formatted message to the browser console, and returns `defaults`. Never throws, never silently widens.
- Example: visiting `/workflows/runs?status=bogus` renders the page with `status: 'all'` (default) and logs a Schema decode error showing the exact field that failed.

## React binding

```ts
// Read current URL + get typed setter:
const [filter, setFilter] = useRouteMatch(workflowRunsIndex, DEFAULTS)

// Patch a single field (navigate with replace so back-button skips filter changes):
setFilter({ status: 'failed' })
```

`useRouteMatch` lives in `@app/router/react` (separate subpath to keep the pure parser zero-react).

## Cross-links

- `.claude/patterns/schema-decode.md` — the boundary-decode principle this extends
- `.claude/rules/frontend.md` — data-flow layering (components → atoms → api)
