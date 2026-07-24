import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type ReportMarkdownViewProps = {
  markdown: string
}

export function ReportMarkdownView({ markdown }: ReportMarkdownViewProps) {
  return (
    <article className="report-markdown px-4 py-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
    </article>
  )
}
