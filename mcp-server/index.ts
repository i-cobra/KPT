#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { openDatabase, ChatStore } from '../shared/db.js'
import { join } from 'path'
import { homedir } from 'os'

const dbPath =
  process.env.KPT_DB_PATH ??
  join(homedir(), '.kpt-chat', 'kpt-chat.db')

const db = openDatabase(dbPath)
const store = new ChatStore(db)

const server = new McpServer({
  name: 'kpt-chat-server',
  version: '1.0.0'
})

server.tool(
  'list_conversations',
  'List recent chat conversations stored in SQLite',
  { limit: z.number().int().min(1).max(100).optional().describe('Max results') },
  async ({ limit }) => {
    const rows = store.listConversations(limit ?? 20)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(rows, null, 2)
        }
      ]
    }
  }
)

server.tool(
  'get_conversation_messages',
  'Get all messages for a conversation by ID',
  { conversation_id: z.string().describe('Conversation UUID') },
  async ({ conversation_id }) => {
    const conv = store.getConversation(conversation_id)
    if (!conv) {
      return {
        content: [{ type: 'text' as const, text: `Conversation not found: ${conversation_id}` }],
        isError: true
      }
    }
    const messages = store.getMessages(conversation_id)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ conversation: conv, messages }, null, 2)
        }
      ]
    }
  }
)

server.tool(
  'search_messages',
  'Search message content across all conversations',
  {
    query: z.string().min(1).describe('Search text'),
    limit: z.number().int().min(1).max(50).optional()
  },
  async ({ query, limit }) => {
    const results = store.searchMessages(query, limit ?? 15)
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(results, null, 2)
        }
      ]
    }
  }
)

server.tool(
  'rename_conversation',
  'Update the title of a conversation',
  {
    conversation_id: z.string(),
    title: z.string().min(1).max(200)
  },
  async ({ conversation_id, title }) => {
    const conv = store.getConversation(conversation_id)
    if (!conv) {
      return {
        content: [{ type: 'text' as const, text: `Conversation not found: ${conversation_id}` }],
        isError: true
      }
    }
    store.updateConversationTitle(conversation_id, title)
    return {
      content: [{ type: 'text' as const, text: `Renamed to: ${title}` }]
    }
  }
)

async function main(): Promise<void> {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error(`KPT MCP server running (db: ${dbPath})`)
}

main().catch((err) => {
  console.error('MCP server failed:', err)
  process.exit(1)
})
