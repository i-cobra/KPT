export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}

export interface ChatMessage {
  id: string
  conversationId: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  createdAt: number
  /** UI-only: failed assistant reply */
  error?: boolean
}

export interface AppError {
  title: string
  message: string
}

export interface OllamaStatus {
  available: boolean
  version?: string
  model: string
  modelInstalled: boolean
  hasFastModel?: boolean
  processor?: string
  error?: string
}

export interface McpToolInfo {
  name: string
  description?: string
}

export interface McpStatus {
  connected: boolean
  tools: McpToolInfo[]
  error?: string
}

export interface StreamChunk {
  type: 'token' | 'done' | 'error' | 'tool_call' | 'thinking'
  content?: string
  error?: string
  toolName?: string
  toolResult?: string
}
