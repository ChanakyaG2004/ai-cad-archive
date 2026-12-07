import { createServer } from 'node:http'

/**
 * Stands in for the Anthropic API. Each reply is a list of blocks, e.g.
 * [{ text: 'Done.' }] or [{ tool: 'put_parts', input: {...} }], or { status: 401 } or 'hang'.
 */
export async function startStub(replies) {
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) })
    const reply = replies.shift()
    if (reply?.status) {
      res.writeHead(reply.status, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ type: 'error', error: { type: 'error', message: 'stub error' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    const n = requests.length
    send('message_start', { message: { id: `msg_${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } })
    if (reply === 'hang') return
    const blocks = reply ?? [{ text: 'The stub has no more replies.' }]
    blocks.forEach((b, index) => {
      const content_block = b.tool ? { type: 'tool_use', id: `toolu_${n}_${index}`, name: b.tool, input: {} } : { type: 'text', text: '' }
      send('content_block_start', { index, content_block })
      const delta = b.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } : { type: 'text_delta', text: b.text }
      send('content_block_delta', { index, delta })
      send('content_block_stop', { index })
    })
    const stop = blocks.find((b) => b.stop)?.stop ?? (blocks.some((b) => b.tool) ? 'tool_use' : 'end_turn')
    send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 50 } })
    send('message_stop', {})
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    requests, replies,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); server.close() }
  }
}

/** Stands in for Ollama. Each reply is the JSON object the model writes, or { status }. */
export async function startOllamaStub(replies) {
  const requests = []
  // Installed models. Empty it to see the first-run setup; a successful pull installs one.
  const models = ['qwen3.5:9b']
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: models.map((name) => ({ name, capabilities: ['completion'] })) }))
    if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['completion', 'thinking'] }))
    if (req.url === '/api/pull') {
      // Two files of different sizes, finishing at different times.
      const lines = JSON.parse(body).model === 'nope'
        ? [{ status: 'pulling manifest' }, { error: 'pull model manifest: file does not exist' }]
        : [{ status: 'pulling manifest' }, { status: 'pulling a', digest: 'a', total: 300, completed: 0 },
            { status: 'pulling b', digest: 'b', total: 100, completed: 100 }, { status: 'pulling a', digest: 'a', total: 300, completed: 300 }, { status: 'success' }]
      const { model } = JSON.parse(body)
      if (model !== 'nope' && !models.includes(model)) models.push(model)
      return res.end(lines.map((l) => JSON.stringify(l) + '\n').join(''))
    }
    const parsed = JSON.parse(body)
    requests.push(parsed)
    if (parsed.options.num_predict === 1) return res.end('{}')
    const reply = replies.shift()
    // delay: milliseconds before answering, to stand in for a slow model.
    if (reply?.delay) await new Promise((r) => setTimeout(r, reply.delay))
    if (reply?.status) return res.writeHead(reply.status).end(JSON.stringify({ error: 'stub error' }))
    // rawText is sent as written, to stand in for a reply that was cut off.
    const text = reply?.rawText ?? JSON.stringify(reply?.raw ?? { plan: '', parts: [], delete: [], assumptions: [], reply: '', ...reply })
    // Split mid-line to prove the reader copes with arbitrary chunk boundaries.
    const lines = [...text.match(/[^]{1,40}/g).map((content) => ({ message: { content } })), { message: { content: '' }, done: true }]
    const raw = lines.map((l) => JSON.stringify(l) + '\n').join('')
    res.write(raw.slice(0, 57))
    setTimeout(() => res.end(raw.slice(57)), 10)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { requests, replies, models, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close() } }
}

export const BARS = {
  parts: [
    { id: 'bottom_bar', name: 'Bottom bar', base: { kind: 'box', x: '2 ft', y: '1 ft', z: '1 in' } },
    { id: 'top_bar', name: 'Top bar', base: { kind: 'box', x: '1 ft', y: '2 ft', z: '1 in' }, placement: { mode: 'against', target: 'bottom_bar', side: 'top' } }
  ],
  assumptions: ['1 in thick', 'Top bar centred on the bottom bar']
}
