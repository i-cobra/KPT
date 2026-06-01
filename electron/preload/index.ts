import { contextBridge, ipcRenderer } from 'electron'
import type {
  Conversation,
  ChatMessage,
  OllamaStatus,
  McpStatus,
  StreamChunk
} from '../../shared/types'

export interface KptApi {
  listConversations: () => Promise<Conversation[]>
  createConversation: () => Promise<Conversation>
  deleteConversation: (id: string) => Promise<void>
  renameConversation: (id: string, title: string) => Promise<void>
  listMessages: (conversationId: string) => Promise<ChatMessage[]>
  sendMessage: (
    conversationId: string,
    content: string,
    useMcp: boolean,
    assistantMessageId: string
  ) => Promise<{ messageId: string; content: string; error?: string }>
  warmupOllama: () => Promise<void>
  pullFastModel: () => Promise<OllamaStatus>
  onStream: (
    callback: (chunk: StreamChunk & { conversationId: string; messageId: string }) => void
  ) => () => void
  getOllamaStatus: () => Promise<OllamaStatus>
  connectMcp: () => Promise<McpStatus>
  disconnectMcp: () => Promise<McpStatus>
  getMcpStatus: () => Promise<McpStatus>
  getDbPath: () => Promise<string>
  openOllamaDownload: () => Promise<void>
}

const api: KptApi = {
  listConversations: () => ipcRenderer.invoke('conversations:list'),
  createConversation: () => ipcRenderer.invoke('conversations:create'),
  deleteConversation: (id) => ipcRenderer.invoke('conversations:delete', id),
  renameConversation: (id, title) => ipcRenderer.invoke('conversations:rename', id, title),
  listMessages: (conversationId) => ipcRenderer.invoke('messages:list', conversationId),
  sendMessage: (conversationId, content, useMcp, assistantMessageId) =>
    ipcRenderer.invoke('chat:send', { conversationId, content, useMcp, assistantMessageId }),
  warmupOllama: () => ipcRenderer.invoke('ollama:warmup'),
  pullFastModel: () => ipcRenderer.invoke('ollama:pull-fast-model'),
  onStream: (callback) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      chunk: StreamChunk & { conversationId: string; messageId: string }
    ): void => callback(chunk)
    ipcRenderer.on('chat:stream', handler)
    return () => ipcRenderer.removeListener('chat:stream', handler)
  },
  getOllamaStatus: () => ipcRenderer.invoke('ollama:status'),
  connectMcp: () => ipcRenderer.invoke('mcp:connect'),
  disconnectMcp: () => ipcRenderer.invoke('mcp:disconnect'),
  getMcpStatus: () => ipcRenderer.invoke('mcp:status'),
  getDbPath: () => ipcRenderer.invoke('app:get-db-path'),
  openOllamaDownload: () => ipcRenderer.invoke('app:open-ollama-download')
}

contextBridge.exposeInMainWorld('kpt', api)
