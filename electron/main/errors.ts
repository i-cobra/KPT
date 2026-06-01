export function isMcpConnectionClosed(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.includes('Connection closed') || msg.includes('-32000')
}

export function formatMcpError(err: unknown): string {
  if (isMcpConnectionClosed(err)) {
    return 'MCP server disconnected (often after a dev reload). Reconnect using the sidebar or send another message.'
  }
  return err instanceof Error ? err.message : 'MCP connect failed'
}

export function formatChatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)

  if (raw.includes('ECONNREFUSED') || raw.includes('fetch failed')) {
    return 'Cannot reach Ollama. Start the Ollama app or run: ollama serve'
  }
  if (raw.includes('404') && raw.toLowerCase().includes('model')) {
    return `Model not found. Run: ollama pull gemma4:e4b`
  }
  if (raw.includes('412')) {
    return 'Ollama version is too old for this model. Update from https://ollama.com/download'
  }

  return raw || 'Chat failed'
}
