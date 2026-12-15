import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { build, exportModel } from '../src/main/kernel/build'
import { listModels, pullModel, sameModel } from '../src/main/ollama'
import { droppedUnit, insetHole, LocalAgent, repeatsAPart, restoreExact, salvage, SYSTEM } from '../src/main/local-agent'
import { partSchema } from '../src/shared/schema'
import { Session } from '../src/main/session'
import type { ChatEvent } from '../src/shared/types'
// @ts-expect-error plain JS helper shared with the end-to-end test
import { BARS, startOllamaStub } from './stub-api.mjs'

let stub: any, session: Session, agent: LocalAgent, events: ChatEvent[]
const ask = (text: string) => agent.run(text, {
  model: 'qwen3.5:9b', bed: [256, 256, 256], unit: 'mm', selectedId: null, askQuestions: true, signal: new AbortController().signal, emit: (e) => events.push(e)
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

it('sends back a part left floating in the air', async () => {
  const at = (position: number[]) => ({ ...cube(), placement: { mode: 'at', position } })
  stub.replies.push({ parts: [{ ...at([0, 0, 40]), id: 'stray' }] }, { parts: [at([0, 0, 0])], reply: 'ok' }, { parts: [at([0, 0, 40])], reply: 'ok' })
  await ask('a cube')
  expect(stub.requests[1].messages.at(-1).content).toMatch(/floats in the air, 40 mm/)
  expect(session.doc.parts.map((p) => p.id)).toEqual(['a'])
  await ask('lift it 40 mm up')
  expect(session.built[0].bounds.min[2]).toBe(40)
})

it('asks the obvious questions without the AI, then combines the answers', async () => {
  stub.replies.push({ parts: [{ ...cube(), id: 'p1', name: 'Left post' }, { ...cube(), id: 'p2', name: 'Right post', placement: { mode: 'at', position: [30, 0, 0] } }], reply: 'ok' }, { reply: 'ok' })
  await ask('two posts')
  await ask('make the post taller')
  await ask('Left post')
  expect(stub.requests).toHaveLength(1)
  expect(events.filter((e) => e.type === 'question').map((e) => e.text)).toEqual(['Which one do you mean?', 'How much taller?'])
  await ask('5 mm')
  expect(stub.requests[1].messages[1].content).toContain('User: make the post taller\nYou asked: Which one do you mean?\nThey answered: Left post\nYou asked: How much taller?\nThey answered: 5 mm')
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

it('keeps the instructions short enough for Ollama to resume from', () => {
  // 6366 characters measured 2,008 tokens with qwen3.5:9b; at 2,085 every request took 10 seconds longer.
  // To go over, shorten something else, or measure prompt_eval_duration on a second request first.
  expect(SYSTEM.length).toBeLessThanOrEqual(6406)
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

it('asks, then builds from the answer together with the request', async () => {
  stub.replies.push({ question: 'How big?', options: ['20 mm', '50 mm', 'You decide'] }, { parts: [cube()], reply: 'Done.' }, { reply: 'ok' })
  await ask('make a box')
  expect(events).toContainEqual({ type: 'question', text: 'How big?', options: ['20 mm', '50 mm'] })
  expect(session.state().canUndo).toBe(false)
  await ask('50 mm')
  expect(stub.requests[1].messages[1].content).toContain('User: make a box\nYou asked: How big?\nThey answered: 50 mm')
  expect(session.doc.parts).toHaveLength(1)
  await ask('thanks')
  expect(stub.requests[2].messages[1].content).toMatch(/User: thanks$/)
})

it('stops asking after two questions, or when told to decide', async () => {
  const q = { question: 'How big?', options: [] }
  stub.replies.push(q, q, { parts: [cube()] }, q, { parts: [cube([{ type: 'hole', face: 'top', d: 2 }])] })
  await ask('make a box'); await ask('big'); await ask('very big')
  await ask('add a lid'); await ask('You decide')
  expect(stub.requests.map((r: any) => 'question' in r.format.properties)).toEqual([true, true, false, true, false])
  expect(stub.requests[4].messages[1].content).toContain('Do not ask anything')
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

it('downloads a model through Ollama, with progress over all its files', async () => {
  const seen: number[] = []
  await pullModel('qwen3.5:9b', (f) => seen.push(f))
  expect(seen).toEqual([0, 0.25, 1])
  await expect(pullModel('nope', () => {})).rejects.toMatchObject({ openSettings: true, message: expect.stringMatching(/no model called "nope"/) })
  expect(sameModel('llama3:latest', 'llama3')).toBe(true)
  expect(sameModel('llama3:8b', 'llama3')).toBe(false)
})

it('keeps the first copy when the model starts repeating a part, and stops it early', async () => {
  stub.replies.push({ parts: [cube([{ type: 'hole', face: 'top', d: 6 }])], reply: 'A block.' })
  await ask('a block with a hole')
  const changed = JSON.stringify(cube([{ type: 'hole', face: 'top', d: 9 }]))
  const old = JSON.stringify(cube([{ type: 'hole', face: 'top', d: 6 }]))
  // What qwen3.5 really did: the change, then the old part over and over until it ran out of room.
  stub.replies.push({ rawText: `{"plan":"Hole to 9 mm.","parts":[${changed},${old},${old},${old},{"id":"a","na` })
  await ask('change the hole to 9 mm')
  expect(stub.requests).toHaveLength(2)
  expect(session.doc.parts[0].features[0]).toMatchObject({ d: 9 })
})

it('salvages finished parts from a reply that was cut off', () => {
  const box = { id: 'b', name: 'B "quoted" {x}', base: { kind: 'box', x: 1, y: 1, z: 1 } }
  expect(salvage(`{"plan":"A \\"b\\".","parts":[${JSON.stringify(box)},{"id":"c","base":{"ki`)).toEqual(
    { plan: 'A "b".', parts: [box], delete: [], assumptions: [], reply: '' })
  expect(salvage(`{"plan":"x","parts":[${JSON.stringify(box)}],"delete":[],"assump`)).toMatchObject({ parts: [box] })
  expect(salvage('{"plan":"x","parts":[{"id":"c","base"')).toBeNull()
  expect(salvage('{"plan":"still thinking')).toBeNull()
  expect(repeatsAPart('{"parts":[{"id":"a","name":"A"},{"id":"b","name":"B","placement":{"target":"a"}}]')).toBe(false)
  expect(repeatsAPart('{"parts":[{"id":"a","name":"A"},{"id": "a", "name":"A"')).toBe(true)
})

it('rests a part placed above another onto it, instead of asking again', async () => {
  // What qwen3.5 really sent for "a 1 ft by 2 ft bar on top of a 2 ft by 1 ft bar".
  const bar = (id: string, x: string, y: string, z: number) =>
    ({ id, name: id === 'top' ? 'Top bar' : 'Bottom bar', base: { kind: 'box', x, y, z: 20 }, placement: { mode: 'at', position: [z ? 30 : 0, 0, z] } })
  stub.replies.push({ parts: [bar('top', '1 ft', '2 ft', 40), bar('bottom', '2 ft', '1 ft', 0)], reply: 'Stacked.' })
  await ask('a 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar')
  expect(stub.requests).toHaveLength(1)
  const top = session.built.find((b) => b.id === 'top')!
  expect(top.bounds.min).toEqual([30 - 152.4, -304.8, 20])
  expect(session.doc.parts[0].placement).toMatchObject({ mode: 'against', target: 'bottom', side: 'top', offset: [30, 0, 0] })
  expect(events).toContainEqual({ type: 'assumptions', items: ['Top bar rests on Bottom bar'] })
})

it('moves holes put on the edge of a face in from it, instead of asking again', async () => {
  // What qwen3.5 really sent for "a plate 80 by 40 and 5 thick with an M3 clearance hole near each corner".
  const hole = (u: number, v: number) => ({ type: 'hole', face: 'top', u, v, d: 3.4, depth: 'through' })
  stub.replies.push({ parts: [{ id: 'plate', name: 'Plate', base: { kind: 'box', x: 80, y: 40, z: 5 }, features: [hole(-35, -20), hole(35, -20), hole(-35, 20), hole(35, 20)] }], reply: 'Done.' })
  await ask('A plate 80 by 40 and 5 thick with an M3 clearance hole near each corner')
  expect(stub.requests).toHaveLength(1)
  expect(session.doc.parts[0].features.map((f: any) => [f.u, f.v])).toEqual([[-35, -15], [35, -15], [-35, 15], [35, 15]])
  expect(session.built[0].volume).toBeCloseTo(16000 - 4 * Math.PI * 1.7 ** 2 * 5, 3)
  expect(events).toContainEqual({ type: 'assumptions', items: ["Plate: holes moved in from the edge so they don't break out"] })
})

it('leaves a hole that is too big for its face to the model', () => {
  const plate = partSchema.parse({ id: 'p', name: 'P', base: { kind: 'box', x: 10, y: 10, z: 5 }, features: [{ type: 'hole', face: 'top', u: 1, d: 9 }] })
  expect(insetHole([plate], 'P: feature 1 (hole) failed: the hole breaks out of the edge; its centre must stay within 0.5 mm (u) and 0.5 mm (v) of the middle')).toBeNull()
  expect(insetHole([plate], 'P: feature 1 (fillet) failed: whatever')).toBeNull()
})

it('gives up on a request that takes too long, and on time a new attempt would not have', async () => {
  const slow = new LocalAgent(session, { totalMs: 400, attemptMs: 250 })
  const run = (text: string) => slow.run(text, {
    model: 'qwen3.5:9b', bed: [256, 256, 256], unit: 'mm', selectedId: null, askQuestions: false, signal: new AbortController().signal, emit: () => {}
  })
  // Still writing when time runs out.
  stub.replies.push({ delay: 2000, parts: [cube()] })
  const t = Date.now()
  await expect(run('a cube')).rejects.toThrow(/taking too long/)
  expect(Date.now() - t).toBeLessThan(1500)
  expect(session.doc.parts).toHaveLength(0)
  // A first attempt that fails late leaves too little time for another.
  const before = stub.requests.length
  stub.replies.push({ delay: 200, parts: [cube([{ type: 'fillet', radius: 8, edges: 'all' }])] })
  await expect(run('a rounded cube')).rejects.toThrow(/taking too long/)
  expect(stub.requests.length - before).toBe(1)
  expect(session.doc.parts).toHaveLength(0)
})

it('sends back a part that ends up below the print bed', async () => {
  // What qwen3.5 sent once for the stacked bars: the lower bar hung under the upper one, through the bed.
  const top = { id: 'top', name: 'Top bar', base: { kind: 'box', x: '1 ft', y: '2 ft', z: 20 } }
  const bottom = { id: 'bottom', name: 'Bottom bar', base: { kind: 'box', x: '2 ft', y: '1 ft', z: 20 }, placement: { mode: 'against', target: 'top', side: 'bottom' } }
  stub.replies.push({ parts: [top, bottom] }, { parts: [{ ...bottom, placement: { mode: 'at', position: [0, 0, 0] } }, { ...top, placement: { mode: 'against', target: 'bottom', side: 'top' } }], reply: 'Stacked.' })
  await ask('a 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar')
  expect(stub.requests[1].messages.at(-1).content).toMatch(/"bottom" goes 20 mm below the print bed/)
  expect(Math.min(...session.built.map((b) => b.bounds.min[2]))).toBe(0)
})
