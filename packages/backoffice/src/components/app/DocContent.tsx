import Markdown from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'

interface Props {
  content: string
}

export function DocContent({ content }: Props) {
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert">
      <Markdown rehypePlugins={[rehypeSlug]} remarkPlugins={[remarkGfm]}>
        {content}
      </Markdown>
    </div>
  )
}
