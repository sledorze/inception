import * as React from 'react'

interface LogoProps {
  size?: number
  className?: string
}

export function GeorgesLogo({ size = 32, className }: LogoProps) {
  return (
    <span aria-label="Georges" className={className} role="img" style={{ fontSize: size * 0.85, lineHeight: 1 }}>
      🧞
    </span>
  )
}

export function AlfredLogo({ size = 32, className }: LogoProps) {
  return (
    <span aria-label="Alfred" className={className} role="img" style={{ fontSize: size * 0.85, lineHeight: 1 }}>
      🤖
    </span>
  )
}
