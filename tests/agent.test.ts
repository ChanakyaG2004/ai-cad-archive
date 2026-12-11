import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Agent, explainError } from '../src/main/agent'
import { build, exportModel } from '../src/main/kernel/build'
import { Session } from '../src/main/session'
import type { ChatEvent } from '../src/shared/types'
// @ts-expect-error plain JS helper shared with the end-to-end test
import { BARS, startStub } from './stub-api.mjs'

let stub: any, session: Session, agent: Agent, events: ChatEvent[], abort: AbortController
const ask = (text: string, selectedId: string | null = null) =>
  agent.run(text, { apiKey: 'test', bed: [256, 256, 256], unit: 'in', askQuestions: true, selectedId, signal: abort.signal, emit: (e) => events.push(e) })
const cube = (id: string, extra = {}) => ({ id, name: id, base: { kind: 'box', x: 10, y: 10, z: 10 }, ...extra })

beforeEach(async () => {
  stub = await startStub([])
  vi.stubEnv('ANTHROPIC_BASE_URL', stub.url)
  session = new Session({ build, exportModel }, () => {})
  agent = new Agent(session)
  events = []
  abort = new AbortController()
})
afterEach(() => { stub.close(); vi.unstubAllEnvs() })

it('builds the two bars, reports assumptions, and is one undo step', async () => {
  stub.replies.push([{ tool: 'put_parts', input: BARS }], [{ text: 'Crossed bars are in place.' }])
  await ask('A 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar')
  expect(session.built[1].bounds.min[2]).toBe(25.4)
  expect(events).toContainEqual({ type: 'assumptions', items: BARS.assumptions })
  const result = stub.requests[1].body.messages.at(-1).content[0]
  expect(JSON.parse(result.content).warnings[0]).toMatch(/too big for the 256/)
  await session.undo()
  expect(session.doc.parts).toHaveLength(0)
  await session.redo()
  expect(session.doc.parts).toHaveLength(2)
})

it('sends a request shape the model accepts', async () => {
  stub.replies.push([{ text: 'Hi.' }])
  await ask('hello')
  const { body, headers } = stub.requests[0]
  expect(body).toMatchObject({ model: 'claude-opus-5-5', stream: true, fallbacks: 'default' })
  expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01')
  for (const key of ['thinking', 'tool_choice', 'temperature']) expect(body).not.toHaveProperty(key)
  for (const t of body.tools) expect(t.input_schema.type).toBe('object')
})

it('feeds kernel and schema errors back so the AI can correct itself', async () => {
  stub.replies.push(
    [{ tool: 'put_parts', input: { parts: [cube('a', { features: [{ type: 'fillet', radius: 8, edges: 'all' }] })] } }],
    [{ tool: 'put_parts', input: { parts: [{ id: 'a', name: 'a', base: { kind: 'box', x: 'big', y: 1, z: 1 } }] } }],
    [{ tool: 'put_parts', input: { parts: [cube('a', { features: [{ type: 'fillet', radius: 2, edges: 'all' }] })] } }],
    [{ text: 'Done.' }]
  )
  await ask('rounded cube')
  const errors = stub.requests[3].body.messages.flatMap((m: any) => m.content).filter((c: any) => c.is_error)
  expect(errors[0].content).toMatch(/radius is probably too large/)
  expect(errors[1].content).toMatch(/not a usable length/)
  expect(session.doc.parts).toHaveLength(1)
})

it('sends the current model and selection, and only ever appends to history', async () => {
  stub.replies.push([{ tool: 'put_parts', input: { parts: [cube('a')] } }], [{ text: 'Done.' }], [{ text: 'Sure.' }])
  await ask('cube')
  await ask('make this taller', 'a')
  const [, second, third] = stub.requests.map((r: any) => r.body.messages)
  const strip = (m: any) => JSON.stringify(m, (k, v) => (k === 'cache_control' ? undefined : v))
  expect(strip(third.slice(0, second.length))).toBe(strip(second))
  expect(third.at(-1).content[0].text).toContain('"id":"a"')
  expect(third.at(-1).content[0].text).toContain('<selected>a</selected>')
})

it('rolls everything back when a request fails part-way', async () => {
  await session.putParts([{ ...cube('keep'), features: [], rotate: [0, 0, 0], placement: { mode: 'at', position: [0, 0, 0] } } as any])
  const before = session.doc
  stub.replies.push([{ tool: 'put_parts', input: { parts: [cube('b')] } }], { status: 401 })
  const error = await ask('add one').catch((e) => e)
  expect(explainError(error)).toMatchObject({ openSettings: true })
  expect(session.doc).toBe(before)
  expect(session.built).toHaveLength(1)
  expect(session.busy).toBe(false)
  stub.replies.push([{ text: 'Hi.' }])
  await ask('hello')
  expect(stub.requests.at(-1).body.messages).toHaveLength(1)
})

it('rolls back when stopped', async () => {
  stub.replies.push([{ tool: 'put_parts', input: { parts: [cube('b')] } }], 'hang')
  const run = ask('add one').catch((e) => e)
  await vi.waitFor(() => expect(stub.requests).toHaveLength(2))
  expect(session.doc.parts).toHaveLength(1)
  abort.abort()
  expect(await run).toBeInstanceOf(Error)
  expect(session.doc.parts).toHaveLength(0)
})

it('does not run tools from refused or truncated replies', async () => {
  for (const stop of ['refusal', 'max_tokens']) {
    stub.replies.push([{ tool: 'put_parts', input: { parts: [cube('b')] }, stop }])
    await expect(ask('x')).rejects.toThrow(/nothing was changed/)
    expect(session.doc.parts).toHaveLength(0)
  }
})

it('leaves resting parts in place when their support is deleted', async () => {
  stub.replies.push([{ tool: 'put_parts', input: BARS }], [{ tool: 'delete_parts', input: { ids: ['bottom_bar'] } }], [{ text: 'Done.' }])
  await ask('x')
  expect(session.built).toHaveLength(1)
  expect(session.built[0].bounds.min[2]).toBe(25.4)
})
