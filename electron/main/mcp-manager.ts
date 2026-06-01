import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { existsSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import type { McpStatus, McpToolInfo } from '../../shared/types'
import type { OllamaTool } from './ollama'
import { formatMcpError, isMcpConnectionClosed } from './errors'

export class McpManager {
  private client: Client | null = null
  private transport: StdioClientTransport | null = null
  private dbPath: string | null = null
  private connectPromise: Promise<McpStatus> | null = null

  async connect(dbPath: string): Promise<McpStatus> {
    if (this.connectPromise) return this.connectPromise
    this.connectPromise = this.doConnect(dbPath).finally(() => {
      this.connectPromise = null
    })
    return this.connectPromise
  }

  private getSpawnParams(dbPath: string): {
    command: string
    args: string[]
    env: Record<string, string>
    cwd: string
  } {
    const root = app.getAppPath()
    const env: Record<string, string> = {
      ...Object.fromEntries(
        Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)
      ),
      ELECTRON_RUN_AS_NODE: '1',
      KPT_DB_PATH: dbPath
    }

    if (!app.isPackaged) {
      const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')
      const serverEntry = join(root, 'mcp-server', 'index.ts')
      if (!existsSync(tsxCli) || !existsSync(serverEntry)) {
        throw new Error('MCP server files missing. Run npm install in the project root.')
      }
      return {
        command: process.execPath,
        args: [tsxCli, serverEntry],
        env,
        cwd: root
      }
    }

    const serverEntry = join(process.resourcesPath, 'mcp-server', 'index.js')
    return {
      command: process.execPath,
      args: [serverEntry],
      env,
      cwd: root
    }
  }

  private async doConnect(dbPath: string): Promise<McpStatus> {
    await this.disconnect()
    this.dbPath = dbPath

    try {
      const spawn = this.getSpawnParams(dbPath)
      this.transport = new StdioClientTransport({
        ...spawn,
        stderr: 'pipe'
      })

      this.transport.onclose = () => {
        console.error('[kpt] MCP server process exited')
        this.client = null
        this.transport = null
      }

      this.transport.onerror = (error) => {
        console.error('[kpt] MCP transport error:', error)
      }

      const stderr = this.transport.stderr
      if (stderr) {
        stderr.on('data', (chunk) => {
          const text = chunk.toString().trim()
          if (text) console.error('[mcp-server]', text)
        })
      }

      this.client = new Client(
        { name: 'kpt-chat', version: '1.0.0' },
        { capabilities: {} }
      )

      await this.client.connect(this.transport)
      const toolsResult = await this.client.listTools()
      const tools: McpToolInfo[] = (toolsResult.tools ?? []).map((t) => ({
        name: t.name,
        description: t.description
      }))
      return { connected: true, tools }
    } catch (err) {
      await this.disconnect()
      return {
        connected: false,
        tools: [],
        error: formatMcpError(err)
      }
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close()
      } catch {
        // ignore
      }
      this.client = null
    }
    if (this.transport) {
      try {
        await this.transport.close()
      } catch {
        // ignore
      }
      this.transport = null
    }
  }

  getStatus(): McpStatus {
    return {
      connected: !!this.client,
      tools: []
    }
  }

  private async ensureConnected(): Promise<void> {
    if (this.client) return
    if (!this.dbPath) throw new Error('MCP is not initialized')
    const status = await this.connect(this.dbPath)
    if (!status.connected) {
      throw new Error(status.error ?? 'MCP not connected')
    }
  }

  private async withReconnect<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureConnected()
    try {
      return await fn()
    } catch (err) {
      if (!isMcpConnectionClosed(err)) throw err
      console.error('[kpt] MCP connection lost, reconnecting...')
      await this.disconnect()
      await this.ensureConnected()
      return fn()
    }
  }

  async listOllamaTools(): Promise<OllamaTool[]> {
    return this.withReconnect(async () => {
      const { tools } = await this.client!.listTools()
      return (tools ?? []).map((tool) => ({
        type: 'function' as const,
        function: {
          name: tool.name,
          description: tool.description ?? tool.name,
          parameters: (tool.inputSchema as Record<string, unknown>) ?? {
            type: 'object',
            properties: {}
          }
        }
      }))
    })
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    return this.withReconnect(async () => {
      const result = await this.client!.callTool({ name, arguments: args })
      const content = Array.isArray(result.content) ? result.content : []
      const texts = content
        .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
        .map((c) => c.text)
      return texts.join('\n') || JSON.stringify(result.content)
    })
  }
}
