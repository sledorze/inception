import { Effect, FileSystem, Schema } from 'effect'
import * as HttpRouter from 'effect/unstable/http/HttpRouter'
import { jsonOk, textErr, withRole } from '../adapters/driving/http/guards.ts'

const DOCS_ROOT = `${import.meta.dirname}/../../../../docs`

const ALLOWED_DOCS: Record<string, string> = {
  experts: 'EXPERTS.md',
  'formal-primer': 'formal-methods-primer.md',
  'meta-loops': 'META-LOOPS.md',
  spec: 'SPEC.md',
  'spec-nav': 'SPEC-nav.md',
}

export const adminGetDocRoute = HttpRouter.add(
  'GET',
  '/api/admin/docs/:name',
  withRole('admin')(
    Effect.gen(function* () {
      const { name } = yield* HttpRouter.schemaPathParams(Schema.Struct({ name: Schema.String }))
      const file = ALLOWED_DOCS[name]
      if (file === undefined) {
        return textErr('Not found', 404)
      }
      const fs = yield* FileSystem.FileSystem
      const readResult = yield* fs.readFileString(`${DOCS_ROOT}/${file}`).pipe(Effect.result)
      if (readResult._tag === 'Failure') {
        return textErr(`Doc file not found on disk: ${file}`, 404)
      }
      const content = readResult.success
      return jsonOk({ content, name })
    }),
  ),
)
