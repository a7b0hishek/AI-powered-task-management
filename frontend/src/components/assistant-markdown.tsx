import ReactMarkdown from 'react-markdown'

export default function AssistantMarkdown({ children }: { children: string }) {
  return <ReactMarkdown>{children}</ReactMarkdown>
}
