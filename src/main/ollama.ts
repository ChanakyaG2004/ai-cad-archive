import { AgentError, type AgentContext } from './tools'

/** Ollama on this computer. Nothing leaves the machine. */
const ollamaUrl = () => process.env.AICAD_OLLAMA_URL ?? 'http://127.0.0.1:11434'
export const CONTEXT_TOKENS = 16_384
export const KEEP_LOADED_SECONDS = 30 * 60
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface ChatOptions {
  temperature: number
  think?: boolean
  limit?: number
  /** Stop reading early once the reply so far shows it has gone wrong. */
  stopWhen?: (content: string) => boolean
}

/** Asks for one JSON object in the given format and returns its text. */
export async function chat(messages: ChatMessage[], format: object, ctx: AgentContext & { model: string }, options: ChatOptions): Promise<string> {
  const think = Boolean(options.think) && (await canThink(ctx.model))
  const response = await request('/api/chat', {
    method: 'POST',
    signal: ctx.signal,
    body: JSON.stringify({
      model: ctx.model, messages, format, stream: true, think, keep_alive: KEEP_LOADED_SECONDS,
      options: { temperature: options.temperature, num_ctx: CONTEXT_TOKENS, num_predict: options.limit ?? 4096 }
    })
  })
  let content = ''
  let finished = false
  for await (const chunk of jsonLines<{ message?: { content?: string }; error?: string; done?: boolean }>(response)) {
    if (chunk.error) throw new AgentError(`Ollama stopped: ${chunk.error}`)
    if (!content && chunk.message?.content) ctx.emit({ type: 'status', text: 'Designing' })
    content += chunk.message?.content ?? ''
    finished ||= Boolean(chunk.done)
    // Constrained models can get stuck writing blanks forever. Leaving the loop also stops Ollama.
    if (/\s{80}$/.test(content) || options.stopWhen?.(content)) return content
  }
  if (!finished) throw new AgentError('Ollama stopped before finishing. Try again.')
  return content
}

/** Ollama streams one JSON object per line, split at arbitrary points. */
async function* jsonLines<T>(response: Response): AsyncGenerator<T> {
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const bytes of response.body!) {
    buffer += decoder.decode(bytes, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as T
  }
  if (buffer.trim()) yield JSON.parse(buffer) as T
}

/** Has Ollama download a model, reporting progress from 0 to 1. */
export async function pullModel(model: string, onProgress: (fraction: number) => void): Promise<void> {
  const response = await request('/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }) })
  // A model is several files; the progress is over all of them.
  const layers = new Map<string, { total: number; completed: number }>()
  let shown = -1
  for await (const chunk of jsonLines<{ status?: string; digest?: string; total?: number; completed?: number; error?: string }>(response)) {
    if (chunk.error) throw new AgentError(/not exist|not found|manifest/i.test(chunk.error)
      ? `Ollama has no model called "${model}". Choose another in Settings.`
      : `Ollama couldn't download the model: ${chunk.error}`, true)
    if (chunk.digest && chunk.total) layers.set(chunk.digest, { total: chunk.total, completed: chunk.completed ?? 0 })
    const all = [...layers.values()]
    const total = all.reduce((sum, l) => sum + l.total, 0)
    const percent = total ? Math.floor((all.reduce((sum, l) => sum + l.completed, 0) / total) * 100) : 0
    if (percent !== shown) onProgress((shown = percent) / 100)
    if (chunk.status === 'success') return
  }
  throw new AgentError('The download stopped before finishing. Check your internet connection and try again.')
}

/** Whether a model name from Ollama's list is the one asked for; "llama3" is installed as "llama3:latest". */
export const sameModel = (installed: string, wanted: string) => installed === wanted || installed === `${wanted}:latest`

export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(ollamaUrl() + path, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new AgentError("Ollama isn't running. Open the Ollama app, then try again.")
  }
  if (response.ok) return response
  const detail = await response.json().then((b: { error?: string }) => b.error, () => undefined)
  if (response.status === 404) throw new AgentError("That model isn't installed in Ollama. Choose another in Settings.", true)
  throw new AgentError(`Ollama had a problem: ${detail ?? response.status}`)
}

async function canThink(model: string): Promise<boolean> {
  const response = await request('/api/show', { method: 'POST', body: JSON.stringify({ model }) })
  return ((await response.json()) as { capabilities?: string[] }).capabilities?.includes('thinking') ?? false
}

/** Installed chat models, or null when Ollama can't be reached. */
export async function listModels(): Promise<string[] | null> {
  try {
    const response = await request('/api/tags', { signal: AbortSignal.timeout(3000) })
    const { models } = (await response.json()) as { models: { name: string; capabilities?: string[] }[] }
    return models.filter((m) => !m.capabilities || m.capabilities.includes('completion')).map((m) => m.name).sort()
  } catch {
    return null
  }
}
