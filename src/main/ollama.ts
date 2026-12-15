import { AgentError, type AgentContext } from './tools'

/** Ollama on this computer. Nothing leaves the machine. */
const ollamaUrl = () => process.env.AICAD_OLLAMA_URL ?? 'http://127.0.0.1:11434'
export const CONTEXT_TOKENS = 16_384
export const KEEP_LOADED_SECONDS = 30 * 60
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface ChatOptions { temperature: number; think?: boolean; limit?: number }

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
  let buffer = ''
  let content = ''
  let finished = false
  const decoder = new TextDecoder()
  const read = (line: string) => {
    if (!line.trim()) return
    const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean }
    if (chunk.error) throw new AgentError(`Ollama stopped: ${chunk.error}`)
    if (!content && chunk.message?.content) ctx.emit({ type: 'status', text: 'Designing' })
    content += chunk.message?.content ?? ''
    finished ||= Boolean(chunk.done)
  }
  for await (const bytes of response.body!) {
    // Constrained models can get stuck writing blanks forever. Leaving the loop also stops Ollama.
    if (/\s{80}$/.test(content)) return content
    buffer += decoder.decode(bytes, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    lines.forEach(read)
  }
  read(buffer)
  if (!finished) throw new AgentError('Ollama stopped before finishing. Try again.')
  return content
}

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
