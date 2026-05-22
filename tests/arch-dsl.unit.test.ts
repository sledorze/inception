/**
 * Unit tests for the arch-dsl eDSL compiler.
 * Verifies that compileAdapterNoApplication generates correct rule names for both
 * driven and driving sub-layers (M1: generalisation adding driving coverage).
 * Also verifies the e2e boundary rules (M2) are present in the compiled config.
 *
 * Beck: law tests must be mutation-tested, not just existence checks.
 * Cockburn: driving/driven distinction must be structurally enforced by name.
 */
import { describe, expect, it } from 'vitest'
import { architecture } from '../packages/arch-dsl/src/model.ts'

const ruleNames = architecture.forbidden.map((r: { name: string }) => r.name)

describe('arch-dsl eDSL — compileAdapterNoApplication (M1)', () => {
  it('generates host-driven-adapter-no-application for driven sub-layer', () => {
    expect(ruleNames).toContain('host-driven-adapter-no-application')
  })

  it('generates host-driving-adapter-no-application for driving sub-layer', () => {
    expect(ruleNames).toContain('host-driving-adapter-no-application')
  })

  it('driven rule from-path covers adapters/driven/', () => {
    const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-driven-adapter-no-application')
    expect(rule).toBeDefined()
    if (!rule) {
      return
    }
    expect((rule.from as { path: string }).path).toContain('adapters/driven')
  })

  it('driving rule from-path covers adapters/driving/', () => {
    const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-driving-adapter-no-application')
    expect(rule).toBeDefined()
    if (!rule) {
      return
    }
    expect((rule.from as { path: string }).path).toContain('adapters/driving')
  })

  it('both rules forbid the application/ layer as a to-path', () => {
    for (const name of ['host-driven-adapter-no-application', 'host-driving-adapter-no-application']) {
      const rule = architecture.forbidden.find((r: { name: string }) => r.name === name)
      expect(rule).toBeDefined()
      if (!rule) {
        continue
      }
      const toPath = (rule.to as { path: string | string[] }).path
      const paths = Array.isArray(toPath) ? toPath : [toPath]
      expect(
        paths.some((p: string) => p.includes('application')),
        `${name} should forbid application/`,
      ).toBe(true)
    }
  })
})

describe('arch-dsl eDSL — e2e boundary rules (M2)', () => {
  it('generates e2e-no-host-adapters rule', () => {
    expect(ruleNames).toContain('e2e-no-host-adapters')
  })

  it('generates e2e-no-host-src rule', () => {
    expect(ruleNames).toContain('e2e-no-host-src')
  })

  it('e2e-no-host-adapters forbids e2e/ → host adapters/', () => {
    const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'e2e-no-host-adapters')
    expect(rule).toBeDefined()
    if (!rule) {
      return
    }
    expect((rule.from as { path: string }).path).toContain('e2e/')
    expect((rule.to as { path: string }).path).toContain('adapters/')
  })

  it('e2e-no-host-src forbids e2e/ → packages/host/src/', () => {
    const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'e2e-no-host-src')
    expect(rule).toBeDefined()
    if (!rule) {
      return
    }
    expect((rule.from as { path: string }).path).toContain('e2e/')
    expect((rule.to as { path: string }).path).toContain('host/src/')
  })
})

describe('arch-dsl eDSL — cross-direction isolation', () => {
  it('generates host-driving-no-driven-adapter rule', () => {
    expect(ruleNames).toContain('host-driving-no-driven-adapter')
  })

  it('generates host-no-adapter-import rule (composition root isolation)', () => {
    expect(ruleNames).toContain('host-no-adapter-import')
  })

  it('total rule count is at least 31 (baseline after M1+M2)', () => {
    expect(architecture.forbidden.length).toBeGreaterThanOrEqual(31)
  })
})

describe('arch-dsl eDSL — driven-adapter flat-file sibling isolation (P86 sub-case b)', () => {
  const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-no-cross-driven-adapter-files')

  it('generates host-no-cross-driven-adapter-files rule for flat .ts siblings', () => {
    expect(rule).toBeDefined()
  })

  it('from-path matches a flat .ts file directly under adapters/driven/ with a backref group', () => {
    if (!rule) {
      return
    }
    const fromPath = (rule.from as { path: string }).path
    expect(fromPath).toContain('adapters/driven/')
    expect(fromPath).toContain('([^/]+)')
    expect(fromPath).toMatch(/\\\.ts\$$/u)
  })

  it('pathNot uses $1 backref to exclude self-import (cross-sibling only)', () => {
    if (!rule) {
      return
    }
    const to = rule.to as { path: string; pathNot: string[] }
    expect(to.path).toContain('adapters/driven/')
    expect(to.pathNot.some(p => p.includes('$1'))).toBe(true)
  })

  it('directory variant (host-no-cross-driven-adapter) coexists for sub-folder layouts', () => {
    expect(ruleNames).toContain('host-no-cross-driven-adapter')
  })
})

describe('arch-dsl eDSL — routes sibling isolation (P86 sub-case a)', () => {
  const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-no-cross-routes')

  it('generates host-no-cross-routes rule when entrypoint.routes is declared', () => {
    expect(rule).toBeDefined()
  })

  it('from-path matches a flat .ts file inside routes/ with a backref group', () => {
    if (!rule) {
      return
    }
    const fromPath = (rule.from as { path: string }).path
    expect(fromPath).toContain('routes/')
    expect(fromPath).toContain('([^/]+)')
    expect(fromPath).toMatch(/\\\.ts\$$/u)
  })

  it('pathNot uses $1 backref to exclude self-import (cross-sibling only)', () => {
    if (!rule) {
      return
    }
    const to = rule.to as { path: string; pathNot: string[] }
    expect(to.path).toContain('routes/')
    expect(to.pathNot.some(p => p.includes('$1'))).toBe(true)
  })
})

describe('arch-dsl eDSL — tools sibling isolation (P86 sub-case c — GeorgesToolkit mini-hex)', () => {
  const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-no-cross-tools')

  it('generates host-no-cross-tools rule for flat .ts siblings under adapters/driving/tools/', () => {
    expect(rule).toBeDefined()
  })

  it('from-path matches a flat .ts file inside adapters/driving/tools/ with a backref group', () => {
    if (!rule) {
      return
    }
    const fromPath = (rule.from as { path: string }).path
    expect(fromPath).toContain('adapters/driving/tools/')
    expect(fromPath).toContain('([^/]+)')
    expect(fromPath).toMatch(/\\\.ts\$$/u)
  })

  it('pathNot uses $1 backref to exclude self-import (cross-sibling only)', () => {
    if (!rule) {
      return
    }
    const to = rule.to as { path: string; pathNot: string[] }
    expect(to.path).toContain('adapters/driving/tools/')
    expect(to.pathNot.some(p => p.includes('$1'))).toBe(true)
  })

  it('helpers/ sub-directory is not a flat sibling — shared code lives there', () => {
    if (!rule) {
      return
    }
    const fromPath = (rule.from as { path: string }).path
    // The pattern '([^/]+)\\.ts$' only matches files directly under tools/,
    // not files nested inside tools/<subdir>/, so helpers/<file>.ts won't match.
    expect(fromPath.endsWith(String.raw`([^/]+)\.ts$`)).toBe(true)
  })
})

describe('arch-dsl eDSL — application siblings isolation (P86 sub-case d — sagas)', () => {
  const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-no-cross-application')

  it('generates host-no-cross-application rule for flat .ts siblings under application/', () => {
    expect(rule).toBeDefined()
  })

  it('from-path matches a flat .ts file inside application/ with a backref group', () => {
    if (!rule) {
      return
    }
    const fromPath = (rule.from as { path: string }).path
    expect(fromPath).toContain('application/')
    expect(fromPath).toContain('([^/]+)')
    expect(fromPath.endsWith(String.raw`([^/]+)\.ts$`)).toBe(true)
  })

  it('pathNot uses $1 backref to exclude self-import (cross-sibling only)', () => {
    if (!rule) {
      return
    }
    const to = rule.to as { path: string; pathNot: string[] }
    expect(to.path).toContain('application/')
    expect(to.pathNot.some(p => p.includes('$1'))).toBe(true)
  })
})

describe('arch-dsl eDSL — skip-the-application route ban (P77/P86)', () => {
  const rule = architecture.forbidden.find((r: { name: string }) => r.name === 'host-routes-no-driven-ports')

  it('generates host-routes-no-driven-ports rule', () => {
    expect(rule).toBeDefined()
  })

  it('forbids routes/* → ports/driven/* by default', () => {
    if (!rule) {
      return
    }
    const from = rule.from as { path: string; pathNot?: string[] }
    const to = rule.to as { path: string }
    expect(from.path).toContain('routes/')
    expect(to.path).toContain('ports/driven/')
  })

  it('legacy routes are explicitly exempted; new files have no escape hatch', () => {
    if (!rule) {
      return
    }
    const from = rule.from as { path: string; pathNot?: string[] }
    const pathNot = from.pathNot ?? []
    expect(pathNot).toEqual(
      expect.arrayContaining([
        expect.stringContaining('routes/admin'),
        expect.stringContaining('routes/goals'),
        expect.stringContaining('routes/sessions'),
        expect.stringContaining('routes/settings'),
        expect.stringContaining('routes/tenants'),
        expect.stringContaining('routes/working-method'),
      ]),
    )
    // routes/data.ts (the new modular template) is NOT in the exemption list.
    expect(pathNot.some(p => p.includes('routes/data'))).toBeFalsy()
  })
})
