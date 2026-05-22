/**
 * P84 split (5/5) of the original `oxlint-rules.unit.test.ts`:
 * the `design-system/*` rule family — raw interactive elements vs shadcn
 * wrappers, raw palette colors vs semantic tokens, and the no-inline-style
 * bypass guard. All tests run against the frontend (`packages/app`) config.
 */
import { afterAll, beforeAll, describe, expect, it } from '@effect/vitest'
import { FRONTEND_CONFIG, setupOxlintFixtures, type OxlintFixtures } from '../helpers/oxlintFixtures.ts'

let fx: OxlintFixtures
beforeAll(() => {
  fx = setupOxlintFixtures('designSystem')
})
afterAll(() => {
  fx.cleanup()
})

// ── design-system/no-raw-interactive-element ─────────────────────────────────

const RULE = 'no-raw-interactive-element'

const designSystemCases: { desc: string; expectError: boolean; path: string; src: string }[] = [
  {
    desc: 'raw <button> in src/ → error',
    expectError: true,
    path: 'packages/app/src/Probe.tsx',
    src: `export const Probe = () => <button type="button">x</button>\n`,
  },
  {
    desc: 'raw <textarea> in src/ → error',
    expectError: true,
    path: 'packages/app/src/ProbeTa.tsx',
    src: `export const ProbeTa = () => <textarea />\n`,
  },
  {
    desc: 'shadcn <Button> component in src/ → allowed',
    expectError: false,
    path: 'packages/app/src/ProbeOk.tsx',
    src: `import { Button } from '@app/design-system/button'\nexport const ProbeOk = () => <Button>x</Button>\n`,
  },
  {
    desc: 'raw <button> in src/components/ui/ → allowed (shadcn wraps raw elements)',
    expectError: false,
    path: 'packages/app/src/components/ui/probe-ui.tsx',
    src: `export const ProbeUi = () => <button type="button">x</button>\n`,
  },
]

describe('design-system/no-raw-interactive-element — raw HTML vs shadcn/ui', () => {
  it.each(designSystemCases)('$desc', ({ path, src, expectError }) => {
    const { stdout } = fx.lint(path, src, FRONTEND_CONFIG)
    if (expectError) {
      expect(stdout).toContain(RULE)
    } else {
      expect(stdout).not.toContain(RULE)
    }
  })

  it('the diagnostic invites the shadcn component + install command', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeMsg.tsx',
      `export const ProbeMsg = () => <button type="button">x</button>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).toContain('<Button>')
    expect(stdout).toContain('@app/design-system/button')
    expect(stdout).toContain('packages/design-system/src/')
  })
})

// ── design-system/no-raw-color-utility ───────────────────────────────────────

const COLOR_RULE = 'no-raw-color-utility'

const colorCases: { desc: string; expectError: boolean; path: string; src: string }[] = [
  {
    desc: 'raw palette color in string literal className → error',
    expectError: true,
    path: 'packages/app/src/ProbeColor.tsx',
    src: `export const X = () => <div className="bg-red-50 text-red-800">x</div>\n`,
  },
  {
    desc: 'raw palette color in template literal ternary → error',
    expectError: true,
    path: 'packages/app/src/ProbeColorTmpl.tsx',
    src: "export const X = (f: boolean) => <div className={`base ${f ? 'bg-red-50' : 'bg-green-50'}`}>x</div>\n",
  },
  {
    desc: 'semantic token in className → allowed',
    expectError: false,
    path: 'packages/app/src/ProbeColorOk.tsx',
    src: `export const X = () => <div className="bg-destructive text-muted-foreground">x</div>\n`,
  },
  {
    desc: 'semantic token with opacity modifier → allowed',
    expectError: false,
    path: 'packages/app/src/ProbeColorOpacity.tsx',
    src: `export const X = () => <div className="bg-destructive/10 text-success">x</div>\n`,
  },
  {
    desc: 'raw palette color in src/components/ui/ → allowed (shadcn internals)',
    expectError: false,
    path: 'packages/app/src/components/ui/probe-color-ui.tsx',
    src: `export const X = () => <div className="bg-red-50">x</div>\n`,
  },
]

describe('design-system/no-raw-color-utility — palette colors vs semantic tokens', () => {
  it.each(colorCases)('$desc', ({ path, src, expectError }) => {
    const { stdout } = fx.lint(path, src, FRONTEND_CONFIG)
    if (expectError) {
      expect(stdout).toContain(COLOR_RULE)
    } else {
      expect(stdout).not.toContain(COLOR_RULE)
    }
  })

  it('the diagnostic names the matched token and invites semantic alternatives', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeColorMsg.tsx',
      `export const X = () => <div className="text-gray-500">x</div>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).toContain("'text-gray-500'")
    expect(stdout).toContain('text-muted-foreground')
    expect(stdout).toContain('index.css')
  })
})

// ── design-system/no-inline-style ────────────────────────────────────────────

const STYLE_RULE = 'no-inline-style'

describe('design-system/no-inline-style — style={{}} bypass', () => {
  it('style={{}} in src/ → error', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeStyle.tsx',
      `export const X = () => <div style={{ color: 'red' }}>x</div>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).toContain(STYLE_RULE)
  })

  it('no style attr → allowed', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeStyleOk.tsx',
      `export const X = () => <div className="text-foreground">x</div>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).not.toContain(STYLE_RULE)
  })

  it('style={{}} in src/components/ui/ → allowed', () => {
    const { stdout } = fx.lint(
      'packages/app/src/components/ui/probe-style-ui.tsx',
      `export const X = () => <div style={{ color: 'red' }}>x</div>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).not.toContain(STYLE_RULE)
  })
})

// ── design-system/no-raw-interactive-element — <section> → Card ──────────────

describe('design-system/no-raw-interactive-element — <section> invitation', () => {
  it('raw <section> in src/ → error with Card invite', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeSection.tsx',
      `export const X = () => <section className="p-4"><h2>Title</h2></section>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).toContain('no-raw-interactive-element')
    expect(stdout).toContain('<Card>')
    expect(stdout).toContain('@app/design-system/card')
  })

  it('shadcn <Card> in src/ → allowed', () => {
    const { stdout } = fx.lint(
      'packages/app/src/ProbeSectionOk.tsx',
      `import { Card } from '@app/design-system/card'\nexport const X = () => <Card className="p-4"><h2>Title</h2></Card>\n`,
      FRONTEND_CONFIG,
    )
    expect(stdout).not.toContain('no-raw-interactive-element')
  })
})
