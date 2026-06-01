import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ChatMessage } from '../../../shared/types'

interface Props {
  message: ChatMessage
  streaming?: boolean
  thinking?: boolean
  toolEvents?: Array<{ name: string; result: string }>
}

export function MessageBubble({ message, streaming, thinking, toolEvents }: Props) {
  const isUser = message.role === 'user'
  const isError = message.error === true

  return (
    <div className={`message ${isUser ? 'user' : 'assistant'}${isError ? ' error' : ''}`}>
      {!isUser && <div className="message-role">{isError ? 'Error' : 'KPT'}</div>}
      <div className="message-inner">
        {isUser ? (
          <p style={{ margin: 0 }}>{message.content}</p>
        ) : isError ? (
          <p className="error-message-text">{message.content}</p>
        ) : streaming ? (
          <>
            <pre className="stream-plaintext">{message.content}</pre>
            {(thinking || !message.content) && (
              <span className="typing">Generating…</span>
            )}
          </>
        ) : (
          <>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
            {toolEvents?.map((t, i) => (
              <div key={i} className="tool-badge">
                MCP: {t.name}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
