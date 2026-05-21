import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from '@app/design-system/button'

export function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const preRef = useRef<HTMLPreElement>(null)

  useEffect(() => {
    if (!copied) {
      return
    }
    const id = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(id)
  }, [copied])

  return (
    <div className="group relative mb-2 overflow-hidden rounded-lg shadow-md">
      <pre ref={preRef} className="overflow-x-auto p-4 font-mono text-sm leading-relaxed">
        {children}
      </pre>
      <Button
        aria-label={copied ? 'Copied' : 'Copy code'}
        className="code-copy-btn absolute right-2 top-2 z-10 h-auto w-auto rounded-md p-1.5 opacity-0 transition-all group-hover:opacity-100"
        onClick={() => {
          void navigator.clipboard.writeText(preRef.current?.innerText ?? '')
          setCopied(true)
        }}
        size="icon"
        type="button"
        variant="ghost"
      >
        {copied ?
          <Check className="size-3.5" />
        : <Copy className="size-3.5" />}
      </Button>
    </div>
  )
}
