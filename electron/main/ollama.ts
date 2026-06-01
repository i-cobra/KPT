import { cpus } from 'os'

const OLLAMA_BASE = 'http://127.0.0.1:11434'

/** Prefer smaller model on CPU for much faster tokens/sec */
const MODEL_PRIORITY = ['gemma4:e2b', 'gemma4:e4b', 'gemma4'] as const

let activeModel = 'gemma4:e4b'
export function getActiveModel(): string {
  return activeModel
}

const KEEP_ALIVE = '60m'
const MAX_HISTORY_MESSAGES = 12

const CPU_THREADS = Math.max(4, cpus().length)

/** Aggressive settings for low-latency local chat */
const FAST_CHAT_OPTIONS = {
  num_ctx: 4096,
  num_predict: 768,
  num_batch: 512,
  num_thread: CPU_THREADS,
  num_gpu: -1,
  temperature: 0.6,
  top_p: 0.85,
  top_k: 40,
  repeat_penalty: 1.1
}

export interface OllamaMessage {
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  tool_calls?: unknown[]
  tool_name?: string
}

export interface OllamaTool {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

function isModelInstalled(names: string[], target: string): boolean {
  return names.some(
    (n) => n === target || n.startsWith(`${target}:`) || n.split(':')[0] === target
  )
}

async function listModelNames(): Promise<string[]> {
  const tags = await fetch(`${OLLAMA_BASE}/api/tags`, { signal: AbortSignal.timeout(5000) })
  if (!tags.ok) return []
  const data = (await tags.json()) as { models?: Array<{ name: string }> }
  return data.models?.map((m) => m.name) ?? []
}

export async function resolveFastestModel(): Promise<string> {
  const names = await listModelNames()
  for (const candidate of MODEL_PRIORITY) {
    if (isModelInstalled(names, candidate)) {
      activeModel = candidate
      return activeModel
    }
  }
  return activeModel
}

export function trimMessages(messages: OllamaMessage[], max = MAX_HISTORY_MESSAGES): OllamaMessage[] {
  if (messages.length <= max) return messages
  const system = messages.filter((m) => m.role === 'system')
  const rest = messages.filter((m) => m.role !== 'system')
  return [...system, ...rest.slice(-max)]
}

export async function warmupModel(): Promise<void> {
  const model = await resolveFastestModel()
  try {
    await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '.' }],
        stream: false,
        keep_alive: KEEP_ALIVE,
        options: { ...FAST_CHAT_OPTIONS, num_predict: 1 }
      })
    })
  } catch {
    // non-fatal
  }
}

export async function checkOllama(): Promise<{
  available: boolean
  version?: string
  model: string
  modelInstalled: boolean
  hasFastModel: boolean
  processor?: string
  error?: string
}> {
  try {
    const res = await fetch(`${OLLAMA_BASE}/api/version`, {
      signal: AbortSignal.timeout(3000)
    })
    if (!res.ok) {
      return {
        available: false,
        model: activeModel,
        modelInstalled: false,
        hasFastModel: false,
        error: `HTTP ${res.status}`
      }
    }
    const data = (await res.json()) as { version?: string }
    const names = await listModelNames()
    await resolveFastestModel()
    const installed = names.length > 0 && isModelInstalled(names, activeModel)
    const hasFastModel = isModelInstalled(names, 'gemma4:e2b')

    let processor: string | undefined
    try {
      const ps = await fetch(`${OLLAMA_BASE}/api/ps`, { signal: AbortSignal.timeout(3000) })
      if (ps.ok) {
        const psData = (await ps.json()) as { models?: Array<{ name: string; processor?: string }> }
        processor = psData.models?.find((m) => m.name.startsWith('gemma4'))?.processor
      }
    } catch {
      // ignore
    }

    return {
      available: true,
      version: data.version,
      model: activeModel,
      modelInstalled: installed,
      hasFastModel,
      processor
    }
  } catch (err) {
    return {
      available: false,
      model: activeModel,
      modelInstalled: false,
      hasFastModel: false,
      error: err instanceof Error ? err.message : 'Ollama not reachable'
    }
  }
}

export async function pullModel(tag: string): Promise<void> {
  const res = await fetch(`${OLLAMA_BASE}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: tag, stream: false })
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Pull failed: ${res.status} ${text}`)
  }
}

export async function* streamChat(
  messages: OllamaMessage[],
  tools?: OllamaTool[]
): AsyncGenerator<{ type: 'token' | 'done' | 'tool_calls'; content?: string; toolCalls?: unknown[] }> {
  const model = await resolveFastestModel()
  const body: Record<string, unknown> = {
    model,
    messages: trimMessages(messages),
    stream: true,
    keep_alive: KEEP_ALIVE,
    options: FAST_CHAT_OPTIONS
  }
  if (tools?.length) {
    body.tools = tools
  }

  const res = await fetch(`${OLLAMA_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Ollama chat failed: ${res.status} ${text}`)
  }

  const reader = res.body?.getReader()
  if (!reader) throw new Error('No response body')

  const decoder = new TextDecoder()
  let buffer = ''
  let cumulativeContent = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const chunk = JSON.parse(line) as {
          message?: { content?: string; tool_calls?: unknown[] }
          done?: boolean
        }
        const piece = chunk.message?.content
        if (piece) {
          let delta = piece
          if (piece.startsWith(cumulativeContent)) {
            delta = piece.slice(cumulativeContent.length)
            cumulativeContent = piece
          } else {
            cumulativeContent += piece
          }
          if (delta) {
            yield { type: 'token', content: delta }
          }
        }
        if (chunk.message?.tool_calls?.length) {
          yield { type: 'tool_calls', toolCalls: chunk.message.tool_calls }
        }
        if (chunk.done) {
          yield { type: 'done' }
        }
      } catch {
        // skip malformed lines
      }
    }
  }
  yield { type: 'done' }
}
