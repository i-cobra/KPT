import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { openDatabase, ChatStore } from '../../shared/db'
import type { Conversation, ChatMessage, OllamaStatus, McpStatus } from '../../shared/types'
import { checkOllama, streamChat, warmupModel, pullModel, type OllamaTool } from './ollama'
import { McpManager } from './mcp-manager'
import { waitForDevServer } from './dev-server'
import { getPreloadPath } from './paths'
import { formatChatError, formatMcpError } from './errors'

let mainWindow: BrowserWindow | null = null
let store: ChatStore
let dbPath: string
const mcpManager = new McpManager()

function getDbPath(): string {
  return join(app.getPath('userData'), 'kpt-chat.db')
}

function toConversation(row: {
  id: string
  title: string
  created_at: number
  updated_at: number
}): Conversation {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function toMessage(row: {
  id: string
  conversation_id: string
  role: string
  content: string
  created_at: number
}): ChatMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role as ChatMessage['role'],
    content: row.content,
    createdAt: row.created_at
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#212121',
    webPreferences: {
      preload: getPreloadPath(__dirname),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    void (async () => {
      try {
        await waitForDevServer(devUrl)
        await mainWindow?.loadURL(devUrl)
      } catch (err) {
        console.error('[kpt] Dev server not ready:', err)
      }
    })()
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.kpt.chat')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  dbPath = getDbPath()
  store = new ChatStore(openDatabase(dbPath))

  ipcMain.handle('conversations:list', () => {
    return store.listConversations().map(toConversation)
  })

  ipcMain.handle('conversations:create', () => {
    const id = randomUUID()
    const conv = store.createConversation(id)
    return toConversation(conv)
  })

  ipcMain.handle('conversations:delete', (_, id: string) => {
    store.deleteConversation(id)
  })

  ipcMain.handle('conversations:rename', (_, id: string, title: string) => {
    store.updateConversationTitle(id, title)
  })

  ipcMain.handle('messages:list', (_, conversationId: string) => {
    return store.getMessages(conversationId).map(toMessage)
  })

  ipcMain.handle('ollama:status', async (): Promise<OllamaStatus> => {
    return checkOllama()
  })

  ipcMain.handle('ollama:warmup', async () => {
    await warmupModel()
  })

  ipcMain.handle('ollama:pull-fast-model', async () => {
    await pullModel('gemma4:e2b')
    await warmupModel()
    return checkOllama()
  })

  ipcMain.handle('mcp:connect', async (): Promise<McpStatus> => {
    return mcpManager.connect(dbPath)
  })

  ipcMain.handle('mcp:disconnect', async () => {
    await mcpManager.disconnect()
    return { connected: false, tools: [] }
  })

  ipcMain.handle('mcp:status', async (): Promise<McpStatus> => {
    if (!mcpManager.getStatus().connected) {
      return { connected: false, tools: [] }
    }
    try {
      const tools = await mcpManager.listOllamaTools()
      return {
        connected: true,
        tools: tools.map((t) => ({
          name: t.function.name,
          description: t.function.description
        }))
      }
    } catch (err) {
      return {
        connected: false,
        tools: [],
        error: formatMcpError(err)
      }
    }
  })

  ipcMain.handle(
    'chat:send',
    async (
      event,
      payload: {
        conversationId: string
        content: string
        useMcp: boolean
        assistantMessageId: string
      }
    ) => {
      const { conversationId, content, useMcp, assistantMessageId } = payload
      const userMsgId = randomUUID()
      store.addMessage(userMsgId, conversationId, 'user', content)

      const history = store.getMessages(conversationId)
      const ollamaMessages = history
        .filter((m) => m.role !== 'tool')
        .map((m) => ({
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content
        }))

      let tools: OllamaTool[] | undefined
      if (useMcp) {
        const mcpStatus = mcpManager.getStatus()
        if (!mcpStatus.connected) {
          await mcpManager.connect(dbPath)
        }
        tools = await mcpManager.listOllamaTools()
      }

      const assistantId = assistantMessageId
      let fullContent = ''

      event.sender.send('chat:stream', {
        conversationId,
        messageId: assistantId,
        type: 'thinking'
      })

      const runStream = async (
        messages: Array<{
          role: 'user' | 'assistant' | 'system' | 'tool'
          content: string
          tool_calls?: unknown[]
          tool_name?: string
        }>,
        withTools?: typeof tools
      ) => {
        for await (const chunk of streamChat(messages, withTools)) {
          if (chunk.type === 'token' && chunk.content) {
            fullContent += chunk.content
            event.sender.send('chat:stream', {
              conversationId,
              messageId: assistantId,
              type: 'token',
              content: chunk.content
            })
          }
          if (chunk.type === 'tool_calls' && chunk.toolCalls && useMcp) {
            for (const tc of chunk.toolCalls as Array<{
              function?: { name?: string; arguments?: string | Record<string, unknown> }
            }>) {
              const fn = tc.function
              if (!fn?.name) continue
              const args =
                typeof fn.arguments === 'string'
                  ? (JSON.parse(fn.arguments) as Record<string, unknown>)
                  : (fn.arguments ?? {})
              const result = await mcpManager.callTool(fn.name, args)
              event.sender.send('chat:stream', {
                conversationId,
                messageId: assistantId,
                type: 'tool_call',
                toolName: fn.name,
                toolResult: result
              })
              messages = [
                ...messages,
                {
                  role: 'assistant' as const,
                  content: fullContent || '',
                  tool_calls: chunk.toolCalls
                },
                { role: 'tool' as const, content: result, tool_name: fn.name }
              ]
              fullContent = ''
              await runStream(messages, withTools)
              return
            }
          }
        }
      }

      try {
        await runStream(ollamaMessages, tools)
        store.addMessage(assistantId, conversationId, 'assistant', fullContent || ' ')

        const msgCount = store.getMessages(conversationId).length
        if (msgCount <= 2) {
          const title =
            content.slice(0, 48).trim() + (content.length > 48 ? '…' : '') || 'New chat'
          store.updateConversationTitle(conversationId, title)
        }

        event.sender.send('chat:stream', {
          conversationId,
          messageId: assistantId,
          type: 'done'
        })

        return { messageId: assistantId, content: fullContent }
      } catch (err) {
        const message = formatChatError(err)
        if (fullContent) {
          store.addMessage(assistantId, conversationId, 'assistant', fullContent)
        }
        event.sender.send('chat:stream', {
          conversationId,
          messageId: assistantId,
          type: 'error',
          error: message
        })
        return { messageId: assistantId, content: fullContent, error: message }
      }
    }
  )

  ipcMain.handle('app:get-db-path', () => dbPath)

  ipcMain.handle('app:open-ollama-download', () => {
    shell.openExternal('https://ollama.com/download')
  })

  createWindow()

  void checkOllama().then((s) => {
    if (s.available && s.modelInstalled) {
      void warmupModel()
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  mcpManager.disconnect()
  if (process.platform !== 'darwin') app.quit()
})
