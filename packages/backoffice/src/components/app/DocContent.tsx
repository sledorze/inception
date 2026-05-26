import type React from 'react'
import Markdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import langBash from 'highlight.js/lib/languages/bash'
import langJson from 'highlight.js/lib/languages/json'
import langMarkdown from 'highlight.js/lib/languages/markdown'
import langPlaintext from 'highlight.js/lib/languages/plaintext'
import langPython from 'highlight.js/lib/languages/python'
import langSql from 'highlight.js/lib/languages/sql'
import langTypescript from 'highlight.js/lib/languages/typescript'
import langYaml from 'highlight.js/lib/languages/yaml'

const LANGUAGES = {
  bash: langBash,
  json: langJson,
  markdown: langMarkdown,
  plaintext: langPlaintext,
  python: langPython,
  sh: langBash,
  sql: langSql,
  ts: langTypescript,
  typescript: langTypescript,
  yaml: langYaml,
}

interface Props {
  content: string
}

const Pre = ({ children, ...props }: React.HTMLAttributes<HTMLPreElement>) => (
  <pre {...props} className="not-prose">
    {children}
  </pre>
)

export function DocContent({ content }: Props) {
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert">
      <Markdown
        components={{ pre: Pre }}
        rehypePlugins={[rehypeSlug, [rehypeHighlight, { detect: true, languages: LANGUAGES }]]}
        remarkPlugins={[remarkGfm]}
      >
        {content}
      </Markdown>
    </div>
  )
}
