import * as React from 'react'
import { cn } from './utils'

// ── ColorSwatch ──────────────────────────────────────────────────────────────

interface ColorSwatchProps {
  color: string
  className?: string
}

const ColorSwatch = ({ color, className }: ColorSwatchProps) => (
  <span
    className={cn('inline-block shrink-0 rounded-sm border border-border', className)}
    style={{ backgroundColor: color }}
    title={color}
  />
)

ColorSwatch.displayName = 'ColorSwatch'

// ── ColorPicker ──────────────────────────────────────────────────────────────

interface ColorPickerProps {
  value: string
  onChange: (hex: string) => void
  id?: string
  className?: string
}

const HEX_RE = /^#[\dA-Fa-f]{6}$/u

const ColorPicker = ({ value, onChange, id, className }: ColorPickerProps) => {
  const generatedId = React.useId()
  const inputId = id ?? generatedId
  const isValid = HEX_RE.test(value)

  return (
    <div className={cn('flex h-10 items-center gap-2', className)}>
      <label
        htmlFor={inputId}
        className="relative flex size-9 shrink-0 cursor-pointer overflow-hidden rounded-sm border border-input shadow-sm transition-opacity hover:opacity-80"
        style={{ backgroundColor: isValid ? value : '#ffffff' }}
      >
        <input
          id={inputId}
          type="color"
          value={isValid ? value : '#ffffff'}
          onChange={e => onChange(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          aria-label="Pick a colour"
        />
      </label>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        maxLength={7}
        placeholder="#6366f1"
        className={cn(
          'h-full w-28 rounded-sm border border-input bg-background px-3 py-2 font-mono text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          !isValid && value.length > 0 && 'border-destructive text-destructive',
        )}
      />
    </div>
  )
}

ColorPicker.displayName = 'ColorPicker'

export { ColorPicker, ColorSwatch }
export type { ColorPickerProps, ColorSwatchProps }
