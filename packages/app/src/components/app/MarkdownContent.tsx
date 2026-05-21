import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { CodeBlock } from './CodeBlock.tsx'
import 'highlight.js/styles/atom-one-dark.css'

const mdComponents: Components = {
  code({ className, children, ...props }) {
    if (className) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    }
    return (
      <code className="rounded-sm bg-muted/80 px-1 py-0.5 font-mono text-[0.82em]" {...props}>
        {children}
      </code>
    )
  },
  em: ({ children }) => <em className="italic">{children}</em>,
  h1: ({ children }) => <h1 className="mb-2 text-base font-bold">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-1.5 text-sm font-bold">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1 text-sm font-semibold">{children}</h3>,
  li: ({ children }) => <li className="mb-0.5">{children}</li>,
  ol: ({ children }) => <ol className="mb-2 list-decimal pl-4">{children}</ol>,
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  tbody: ({ children }) => <tbody>{children}</tbody>,
  td: ({ children }) => <td className="px-2 py-1 align-top text-foreground">{children}</td>,
  th: ({ children }) => <th className="px-2 py-1 text-left font-semibold text-foreground">{children}</th>,
  thead: ({ children }) => <thead className="border-b border-border">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-border last:border-0">{children}</tr>,
  ul: ({ children }) => <ul className="mb-2 list-disc pl-4">{children}</ul>,
}

export function MarkdownContent({ children }: { children: string }) {
  return (
    <Markdown
      components={mdComponents}
      rehypePlugins={[[rehypeHighlight, { detect: true }]]}
      remarkPlugins={[remarkGfm]}
    >
      {children}
    </Markdown>
  )
}
