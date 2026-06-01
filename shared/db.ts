import Database from 'better-sqlite3'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'

export interface ConversationRow {
  id: string
  title: string
  created_at: number
  updated_at: number
}

export interface MessageRow {
  id: string
  conversation_id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  created_at: number
}

export function openDatabase(dbPath: string): Database.Database {
  const dir = join(dbPath, '..')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')

  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New chat',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system', 'tool')),
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation
      ON messages(conversation_id, created_at);
  `)

  return db
}

export class ChatStore {
  constructor(private readonly db: Database.Database) {}

  listConversations(limit = 50): ConversationRow[] {
    return this.db
      .prepare(
        `SELECT id, title, created_at, updated_at
         FROM conversations
         ORDER BY updated_at DESC
         LIMIT ?`
      )
      .all(limit) as ConversationRow[]
  }

  getConversation(id: string): ConversationRow | undefined {
    return this.db
      .prepare(
        `SELECT id, title, created_at, updated_at FROM conversations WHERE id = ?`
      )
      .get(id) as ConversationRow | undefined
  }

  createConversation(id: string, title = 'New chat'): ConversationRow {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO conversations (id, title, created_at, updated_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(id, title, now, now)
    return { id, title, created_at: now, updated_at: now }
  }

  updateConversationTitle(id: string, title: string): void {
    this.db
      .prepare(`UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?`)
      .run(title, Date.now(), id)
  }

  touchConversation(id: string): void {
    this.db
      .prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`)
      .run(Date.now(), id)
  }

  deleteConversation(id: string): void {
    this.db.prepare(`DELETE FROM conversations WHERE id = ?`).run(id)
  }

  getMessages(conversationId: string): MessageRow[] {
    return this.db
      .prepare(
        `SELECT id, conversation_id, role, content, created_at
         FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at ASC`
      )
      .all(conversationId) as MessageRow[]
  }

  addMessage(
    id: string,
    conversationId: string,
    role: MessageRow['role'],
    content: string
  ): MessageRow {
    const now = Date.now()
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, conversationId, role, content, now)
    this.touchConversation(conversationId)
    return {
      id,
      conversation_id: conversationId,
      role,
      content,
      created_at: now
    }
  }

  searchMessages(query: string, limit = 20): Array<MessageRow & { title: string }> {
    const pattern = `%${query}%`
    return this.db
      .prepare(
        `SELECT m.id, m.conversation_id, m.role, m.content, m.created_at, c.title
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.content LIKE ?
         ORDER BY m.created_at DESC
         LIMIT ?`
      )
      .all(pattern, limit) as Array<MessageRow & { title: string }>
  }
}
