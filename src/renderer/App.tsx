import { useCallback, useEffect, useRef, useState } from 'react'
import type { KptApi } from '../../electron/preload/index'
import type {
  AppError,
  Conversation,
  ChatMessage,
  OllamaStatus,
  McpStatus
} from '../../shared/types'
import { ErrorBanner } from './components/ErrorBanner'
import { MessageBubble } from './components/MessageBubble'
import { formatError } from './lib/errors'
import { useThrottledStream } from './hooks/useThrottledStream'

function ElectronRequired() {
  return (
    <div className="empty-state">
      <h1>Desktop app required</h1>
      <p>
        The chat API is only available inside Electron. Close this browser tab and run{' '}
        <code>npm run dev</code> to launch the desktop window.
      </p>
    </div>
  )
}

export default function App() {
  if (!window.kpt) return <ElectronRequired />
  return <ChatApp kpt={window.kpt} />
}

function ChatApp({ kpt }: { kpt: KptApi }) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [useMcp, setUseMcp] = useState(false)
  const [isThinking, setIsThinking] = useState(false)
  const [ollama, setOllama] = useState<OllamaStatus | null>(null)
  const [mcp, setMcp] = useState<McpStatus | null>(null)
  const [toolEvents, setToolEvents] = useState<Array<{ name: string; result: string }>>([])
  const [appError, setAppError] = useState<AppError | null>(null)
  const [pullingFast, setPullingFast] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const streamThrottle = useThrottledStream(32)

  const activeConversation = conversations.find((c) => c.id === activeId)

  const applyTokenBatch = useCallback((batch: Map<string, string>) => {
    setMessages((prev) => {
      let next = prev
      for (const [messageId, delta] of batch) {
        const idx = next.findIndex((m) => m.id === messageId)
        if (idx >= 0) {
          if (next === prev) next = [...prev]
          next[idx] = { ...next[idx], content: next[idx].content + delta }
        }
      }
      return next
    })
  }, [])

  const showError = useCallback((title: string, message: string) => {
    setAppError({ title, message })
  }, [])

  const applyChatError = useCallback(
    (message: string, messageId: string, conversationId: string) => {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === messageId)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = { ...next[idx], content: message, error: true }
          return next
        }
        return [
          ...prev,
          {
            id: messageId,
            conversationId,
            role: 'assistant',
            content: message,
            createdAt: Date.now(),
            error: true
          }
        ]
      })
    },
    []
  )

  const refreshConversations = useCallback(async () => {
    const list = await kpt.listConversations()
    setConversations(list)
    return list
  }, [kpt])

  const refreshOllama = useCallback(async () => {
    const status = await kpt.getOllamaStatus()
    setOllama(status)
    return status
  }, [kpt])

  useEffect(() => {
    void (async () => {
      try {
        const list = await refreshConversations()
        const ollamaStatus = await refreshOllama()
        if (ollamaStatus.available && ollamaStatus.modelInstalled) {
          void kpt.warmupOllama()
        }
        if (ollamaStatus.error) {
          showError('Ollama unavailable', ollamaStatus.error)
        }
        const mcpStatus = await kpt.connectMcp()
        setMcp(mcpStatus)
        if (!mcpStatus.connected && mcpStatus.error) {
          showError('MCP connection failed', mcpStatus.error)
        }
        if (list.length === 0) {
          const conv = await kpt.createConversation()
          setConversations([conv])
          setActiveId(conv.id)
        } else {
          setActiveId(list[0].id)
        }
      } catch (err) {
        showError('Failed to start app', formatError(err))
      }
    })()
  }, [kpt, refreshConversations, refreshOllama, showError])

  useEffect(() => {
    if (!activeId) return
    void kpt.listMessages(activeId).then(setMessages).catch((err) => {
      showError('Failed to load messages', formatError(err))
    })
    setToolEvents([])
  }, [activeId, kpt, showError])

  useEffect(() => {
    const unsub = kpt.onStream((chunk) => {
      if (chunk.conversationId !== activeId) return

      if (chunk.type === 'thinking') {
        setIsThinking(true)
      }

      if (chunk.type === 'token' && chunk.content) {
        setIsThinking(false)
        streamThrottle.push(chunk.messageId, chunk.content, applyTokenBatch)
      }

      if (chunk.type === 'tool_call' && chunk.toolName) {
        setToolEvents((e) => [
          ...e,
          { name: chunk.toolName!, result: chunk.toolResult ?? '' }
        ])
      }

      if (chunk.type === 'done') {
        streamThrottle.flushNow(applyTokenBatch)
        setStreamingId(null)
        setSending(false)
        setIsThinking(false)
        void refreshConversations()
      }

      if (chunk.type === 'error') {
        setSending(false)
        setStreamingId(null)
        setIsThinking(false)
        const msg = chunk.error ?? 'The model failed to respond.'
        showError('Chat failed', msg)
        applyChatError(msg, chunk.messageId, chunk.conversationId)
      }
    })
    return unsub
  }, [activeId, kpt, refreshConversations, showError, applyChatError, streamThrottle, applyTokenBatch])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, toolEvents])

  const handleNewChat = async () => {
    try {
      const conv = await kpt.createConversation()
      setConversations((prev) => [conv, ...prev])
      setActiveId(conv.id)
      setMessages([])
      setToolEvents([])
      setAppError(null)
    } catch (err) {
      showError('Failed to create chat', formatError(err))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await kpt.deleteConversation(id)
    } catch (err) {
      showError('Failed to delete chat', formatError(err))
      return
    }
    const list = await refreshConversations()
    if (activeId === id) {
      if (list.length > 0) {
        setActiveId(list[0].id)
      } else {
        const conv = await kpt.createConversation()
        setConversations([conv])
        setActiveId(conv.id)
      }
    }
  }

  const handleSend = async () => {
    const text = input.trim()
    if (!text || !activeId || sending) return
    if (!ollama?.available || !ollama?.modelInstalled) {
      showError(
        'Model not ready',
        ollama?.error ??
          'Install Ollama (v0.20+) and run: ollama pull gemma4:e4b — or use npm run setup:ollama'
      )
      return
    }

    setInput('')
    setSending(true)
    setToolEvents([])
    setAppError(null)

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId: activeId,
      role: 'user',
      content: text,
      createdAt: Date.now()
    }
    const assistantId = crypto.randomUUID()
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      conversationId: activeId,
      role: 'assistant',
      content: '',
      createdAt: Date.now()
    }
    setMessages((prev) => [...prev, userMsg, assistantPlaceholder])
    setStreamingId(assistantId)
    setIsThinking(true)

    try {
      await kpt.sendMessage(activeId, text, useMcp, assistantId)
    } catch (err) {
      setSending(false)
      setStreamingId(null)
      setIsThinking(false)
      const msg = formatError(err, 'Failed to send message')
      showError('Chat failed', msg)
      applyChatError(msg, assistantId, activeId)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  const needsSetup = !ollama?.available || !ollama?.modelInstalled

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-header">
          <span className="logo">KPT Chat</span>
        </div>
        <button type="button" className="new-chat-btn" onClick={() => void handleNewChat()}>
          + New chat
        </button>
        <div className="conversation-list">
          {conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`conversation-item ${c.id === activeId ? 'active' : ''}`}
              onClick={() => setActiveId(c.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                if (confirm('Delete this chat?')) void handleDelete(c.id)
              }}
              title="Right-click to delete"
            >
              {c.title}
            </button>
          ))}
        </div>
        <div className="status-panel">
          <div className="status-row">
            <span
              className={`status-dot ${
                ollama?.available && ollama?.modelInstalled
                  ? 'ok'
                  : ollama?.available
                    ? 'warn'
                    : 'err'
              }`}
            />
            <span>
              {ollama?.model ?? 'gemma4'}
              {ollama?.modelInstalled ? ' ready' : ollama?.available ? ' not pulled' : ' offline'}
              {ollama?.processor ? ` · ${ollama.processor}` : ''}
            </span>
            {ollama?.error && <div className="status-error-hint">{ollama.error}</div>}
            {ollama?.available && !ollama.hasFastModel && (
              <button
                type="button"
                className="btn btn-secondary mcp-reconnect-btn"
                disabled={pullingFast}
                onClick={() => {
                  setPullingFast(true)
                  void kpt
                    .pullFastModel()
                    .then((s) => {
                      setOllama(s)
                      setAppError(null)
                    })
                    .catch((err) => showError('Download failed', formatError(err)))
                    .finally(() => setPullingFast(false))
                }}
              >
                {pullingFast ? 'Downloading e2b…' : 'Boost: get gemma4:e2b'}
              </button>
            )}
          </div>
          <div className="status-row">
            <span className={`status-dot ${mcp?.connected ? 'ok' : 'err'}`} />
            <span>MCP {mcp?.connected ? `(${mcp.tools.length} tools)` : 'disconnected'}</span>
            {mcp?.error && !mcp.connected && (
              <div className="status-error-hint">{mcp.error}</div>
            )}
          </div>
          <label className="mcp-toggle">
            <input
              type="checkbox"
              checked={useMcp}
              onChange={(e) => setUseMcp(e.target.checked)}
            />
            Use MCP tools in chat
          </label>
          {useMcp && !mcp?.connected && (
            <button
              type="button"
              className="btn btn-secondary mcp-reconnect-btn"
              onClick={() => {
                void kpt
                  .connectMcp()
                  .then(setMcp)
                  .catch((err) => showError('MCP reconnect failed', formatError(err)))
              }}
            >
              Reconnect MCP
            </button>
          )}
        </div>
      </aside>

      <main className="main">
        {appError && (
          <ErrorBanner
            title={appError.title}
            message={appError.message}
            onDismiss={() => setAppError(null)}
          />
        )}

        {needsSetup && (
          <div className="setup-banner">
            <h3>Local model setup required</h3>
            <p>
              Install Ollama (v0.20+), then run: <code>ollama pull gemma4:e4b</code>
              <br />
              Or run from project root: <code>npm run setup:ollama</code>
            </p>
            <div className="setup-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void kpt.openOllamaDownload()}
              >
                Download Ollama
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setAppError(null)
                  void refreshOllama().catch((err) =>
                    showError('Failed to check Ollama', formatError(err))
                  )
                }}
              >
                Check again
              </button>
            </div>
          </div>
        )}

        <header className="chat-header">
          {activeConversation?.title ?? 'New chat'}
        </header>

        {messages.length === 0 && !needsSetup ? (
          <div className="empty-state">
            <h1>How can I help you today?</h1>
            <p>Powered by Gemma 4 (e4b) running locally via Ollama</p>
            <p className="empty-state-hint">
              Speed tip: use <strong>gemma4:e2b</strong> (~2× faster on CPU). Click “Boost” in the
              sidebar if you only have e4b installed.
            </p>
          </div>
        ) : (
          <div className="messages">
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                streaming={m.id === streamingId}
                thinking={m.id === streamingId && isThinking && !m.content}
                toolEvents={m.id === streamingId ? toolEvents : undefined}
              />
            ))}
            <div ref={messagesEndRef} />
          </div>
        )}

        <div className="composer">
          <div className="composer-box">
            <textarea
              rows={1}
              placeholder="Message KPT…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={sending || needsSetup}
            />
            <button
              type="button"
              className="send-btn"
              disabled={sending || !input.trim() || needsSetup}
              onClick={() => void handleSend()}
              aria-label="Send"
            >
              ↑
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
