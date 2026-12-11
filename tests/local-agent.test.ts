import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { build, exportModel } from '../src/main/kernel/build'
import { droppedUnit, listModels, LocalAgent, restoreExact } from '../src/main/local-agent'
import { Session } from '../src/main/session'
import type { ChatEvent } from '../src/shared/types'
// @ts-expect-error plain JS helper shared with the end-to-end test
import { BARS, startOllamaStub } from './stub-api.mjs'

let stub: any, session: Session, agent: LocalAgent, events: ChatEvent[]
const ask = (text: string) => agent.run(text, {
  model: 'qwen3.5:9b', bed: [256, 256, 256], unit: 'mm', selectedId: null, signal: new AbortController().signal, emit: (e) => events.push(e)
})
const cube = (features: unknown[] = []) => ({ id: 'a', name: 'a', base: { kind: 'box', x: 10, y: 10, z: 10 }, features })

beforeEach(async () => {
  stub = await startOllamaStub([])
  vi.stubEnv('AICAD_OLLAMA_URL', stub.url)
  session = new Session({ build, exportModel }, () => {})
  agent = new LocalAgent(session)
  events = []
})
afterEach(() => { stub.close(); vi.unstubAllEnvs() })

it('builds from one reply, as one undo step', async () => {
  stub.replies.push({ ...BARS, reply: 'Done.' })
  await ask('bars')
  expect(session.built[1].bounds.min[2]).toBe(25.4)
  expect(events).toContainEqual({ type: 'assumptions', items: BARS.assumptions })
  await session.undo()
  expect(session.doc.parts).toHaveLength(0)
})

it('retries with the reason, and thinks only on the last try', async () => {
  const bad = { parts: [cube([{ type: 'fillet', radius: 8, edges: 'all' }])] }
  stub.replies.push(bad, bad, { parts: [cube()], reply: 'Done.' })
  await ask('cube')
  expect(stub.requests.map((r: any) => r.think)).toEqual([false, false, true])
  expect(stub.requests[1].messages.at(-1).content).toMatch(/radius is probably too large[^]*Keep every size/)
  expect(session.doc.parts).toHaveLength(1)
})

it('gives up cleanly and leaves the model alone', async () => {
  const bad = { parts: [cube()], delete: ['ghost'] }
  stub.replies.push(bad, bad, bad)
  await expect(ask('cube')).rejects.toThrow(/nothing was changed/)
  expect(session.doc.parts).toHaveLength(0)
})

it('does not accept an unchanged part as success', async () => {
  stub.replies.push({ parts: [cube()], reply: 'A cube.' })
  await ask('make a cube')
  const same = { parts: [cube()], reply: 'Added the hole!' }
  stub.replies.push(same, same, same)
  await expect(ask('add a hole')).rejects.toThrow(/nothing was changed/)
})

it('notices when a unit was dropped', () => {
  const box = (x: unknown) => [{ base: { kind: 'box', x, y: 5, z: 5 } }]
  expect(droppedUnit('a 3/4 inch cube', box(0.75), [])).toBe(0.75)
  expect(droppedUnit('a 1 1/2" cube', box(1.5), [])).toBe(1.5)
  expect(droppedUnit('a 2-foot bar', box(2), [])).toBe(2)
  expect(droppedUnit('a 3/4 inch cube', box('3/4 in'), [])).toBeUndefined()
  expect(droppedUnit('a 3/4 inch cube', box(19.05), [])).toBeUndefined()
  expect(droppedUnit('a 2 mm wall', box(2), [])).toBeUndefined()
  expect(droppedUnit('add a 3 inch post', box(3), box(3))).toBeUndefined()
})

it('restores exact sizes the model rounded', () => {
  const box = (x: number) => ({ base: { kind: 'box', x }, rotate: [0, 0, 305] })
  expect(restoreExact('a 1 foot by 2 foot bar', box(609), [])).toEqual(box(609.6))
  expect(restoreExact('a 1 foot by 2 foot bar', box(-305), [])).toEqual(box(-304.8))
  expect(restoreExact('a 2 ft bar with a 609 mm slot', box(609), [])).toEqual(box(609))
  expect(restoreExact('a 2 ft bar', box(600), [])).toEqual(box(600))
  expect(restoreExact('add a 2 ft bar', box(609), box(609))).toEqual(box(609))
})

it('prepares exactly what the next request starts with, once', async () => {
  stub.replies.push({ reply: 'ok' })
  void agent.prepare('qwen3.5:9b')
  void agent.prepare('qwen3.5:9b')
  await ask('hello') // waits for the preparation instead of racing it
  expect(stub.requests).toHaveLength(3)
  const [first, second, real] = stub.requests
  expect(real.messages[0]).toEqual(first.messages[0])
  expect(real.messages[1].content.startsWith(second.messages[1].content)).toBe(true)
  for (const r of [first, second]) expect(r.options).toEqual({ num_ctx: real.options.num_ctx, num_predict: 1 })
})

it('remembers what was said, not old JSON', async () => {
  stub.replies.push({ parts: [cube()], reply: 'A cube.' }, { reply: 'Yes.' })
  await ask('make a cube')
  await ask('is it a cube?')
  expect(stub.requests[1].messages).toHaveLength(2)
  expect(stub.requests[1].messages[1].content).toContain('User: make a cube\nYou: A cube.')
})

it('explains a missing model and a stopped Ollama', async () => {
  stub.replies.push({ status: 404 })
  await expect(ask('x')).rejects.toMatchObject({ openSettings: true })
  expect(await listModels()).toEqual(['qwen3.5:9b'])
  stub.close()
  await expect(ask('x')).rejects.toThrow(/Open the Ollama app/)
  expect(await listModels()).toBeNull()
})
