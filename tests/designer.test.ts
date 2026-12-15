import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleFor, mightBeAThing } from '../src/main/design/choose'
import { keptAnyway, largestScale, mentionsPiece, onlyTheExample, pieceOf, replaces, statedSize, wholeScale } from '../src/main/design/designer'
import { EXAMPLES } from '../src/main/design/examples'
import { pieceSchema, toParts } from '../src/main/design/pieces'
import { DESIGN_SYSTEM } from '../src/main/design/prompt'
import { build, exportModel } from '../src/main/kernel/build'
import { LocalAgent } from '../src/main/local-agent'
import { Session } from '../src/main/session'
import { partSchema } from '../src/shared/schema'
import type { ChatEvent } from '../src/shared/types'
// @ts-expect-error plain JS helper shared with the end-to-end test
import { startOllamaStub } from './stub-api.mjs'

let stub: any, session: Session, agent: LocalAgent, events: ChatEvent[]
const ask = (text: string) => agent.run(text, {
  model: 'qwen3.5:9b', bed: [256, 256, 256], unit: 'mm', selectedId: null, askQuestions: true, signal: new AbortController().signal, emit: (e) => events.push(e)
})
const reply = (extra: object) => stub.replies.push({ raw: { plan: '', change: [], remove: [], add: [], reply: 'Done.', ...extra } })
const extent = (k: number) => Math.max(...session.built.map((b) => b.bounds.max[k])) - Math.min(...session.built.map((b) => b.bounds.min[k]))
const part = (id: string) => session.doc.parts.find((p) => p.id === id)!
beforeEach(async () => {
  stub = await startOllamaStub([])
  vi.stubEnv('AICAD_OLLAMA_URL', stub.url)
  session = new Session({ build, exportModel }, () => {})
  agent = new LocalAgent(session)
  events = []
})
afterEach(() => { stub.close(); vi.unstubAllEnvs() })

it.each(EXAMPLES)('example: $title', { timeout: 60_000 }, async ({ pieces, words }) => {
  const parsed = pieces.map((p) => pieceSchema.parse(p))
  const built = await build({ format: 'ai-cad', version: 1, parts: parsed.flatMap((p) => toParts(p, parsed)) })
  expect(built.filter((b) => b.pieces > b.copies)).toEqual([])
  expect(new Set(parsed.map((p) => p.id)).size).toBe(parsed.length)
  expect(words.length).toBeGreaterThan(1)
})

it.each([
  ['build me a good looking house', 'house'], ['a castle on a hill', 'castle'], ['make a dog house', 'house'], ['a fire truck', 'fire truck'], ['a red pickup truck', 'truck'],
  ['I want a police car with a siren', 'car'], ['a truck with a tree in the back', 'truck'], ['two cats', 'dog'], ['a clock tower', 'windmill'], ['design a space shuttle', 'rocket']
])('%s starts from the %s', (text, first) => expect(exampleFor(text)?.words[0]).toBe(first))

it.each(['a 60 mm square box open on top', 'make a washer', 'an L bracket with two holes', 'a box for my house keys', '25 mm cube with a hole', 'make it taller', 'a plate 80 by 40 with a hole near each corner', 'a shelf 200 mm long and 80 mm deep'])(
  '%s is a plain part', (text) => { expect(exampleFor(text)).toBeNull(); expect(mightBeAThing(text)).toBe(false) })
it('asks for the closest example to something unknown', () => expect(mightBeAThing('make a hamburger')).toBe(true))

it('reads sizes from the request', () => {
  expect(statedSize('a house 120 mm wide')).toEqual({ axis: 'wide', mm: 120 })
  expect(statedSize('a giraffe, 6 inches tall')).toEqual({ axis: 'tall', mm: 152.4 })
  expect(statedSize('a train that is 1 foot long')).toEqual({ axis: 'wide', mm: 304.8 })
  expect(statedSize('a house')).toBeNull()
  expect(wholeScale('make it twice as big', null)).toBe(2)
  expect(wholeScale('make it bigger\nYou asked: How much bigger?\nThey answered: 50% bigger', null)).toBe(1.5)
  expect(wholeScale('make the roof twice as big', null)).toBeNull()
})

it('starts from an example, applies the changes, sits on the bed and is exactly the size asked for', async () => {
  reply({ change: [{ id: 'body', color: 'white' }], remove: ['spoiler', 'spoiler_posts'], add: [{ id: 'siren', shape: 'box', wide: 8, deep: 24, tall: 5, on: 'roof', color: 'red' }] })
  await ask('a police car 100 mm long')
  expect(extent(0)).toBeCloseTo(100, 0)
  expect(Math.min(...session.built.map((b) => b.bounds.min[2]))).toBeCloseTo(0, 2)
  expect(part('siren')).toBeTruthy()
  expect(part('spoiler')).toBeUndefined()
  expect(part('body').color).toBe('#f2f0ea')
  expect(stub.requests[0].messages[0].content).toBe(DESIGN_SYSTEM)
  await session.undo()
  expect(session.doc.parts).toEqual([])
  expect(session.doc.design).toBeUndefined()
})

it('edits the design on screen, keeping what the user changed or added by hand', async () => {
  reply({ change: [{ id: 'body', color: 'white' }] })
  await ask('a white car')
  await session.putParts([{ ...part('spoiler'), color: '#123456' }, partSchema.parse({ id: 'mine', name: 'Mine', base: { kind: 'box', x: 5, y: 5, z: 5 }, placement: { mode: 'at', position: [100, 0, 0] } })])
  await session.deleteParts(['mirrors'])
  reply({ change: [{ id: 'roof', color: 'red' }] })
  await ask('make the roof red')
  expect(part('roof').color).toBe('#b5402f')
  expect(part('spoiler').color).toBe('#123456')
  expect(part('mine')).toBeTruthy()
  expect(part('mirrors')).toBeUndefined()
  const wide = extent(0)
  await session.deleteParts(['mine'])
  const before = stub.requests.length
  await ask('make it twice as big')
  expect(stub.requests).toHaveLength(before)
  expect(extent(0)).toBeGreaterThan(wide)
})

it('leaves out a piece that cannot be built and says so', async () => {
  reply({ change: [{ id: 'body', color: 'red' }], add: [
    { id: 'bad', shape: 'box', wide: 5, deep: 500, tall: 5, on: 'roof', sides: ['front'], color: 'red', cut: true },
    { id: 'lost', shape: 'box', wide: 5, deep: 5, tall: 5, on: 'nowhere', color: 'red' }, { id: 'nonsense', shape: 'blob' }] })
  await ask('a red car')
  expect(part('lost')).toBeUndefined()
  expect(part('body')).toBeTruthy()
  expect(session.built.length).toBeGreaterThan(10)
})

it('goes back to nothing when stopped or broken', async () => {
  stub.replies.push({ status: 500 })
  await expect(ask('a stone castle')).rejects.toThrow()
  expect(session.doc.parts).toEqual([])
})

it('a detailed model exports as one watertight-ready file in each format', { timeout: 120_000 }, async () => {
  await ask('a house 100 mm wide')
  for (const f of ['stl', '3mf', 'step'] as const) expect((await exportModel(session.doc, f, null)).length, f).toBeGreaterThan(10_000)
})

// The plain-part instructions are checked in local-agent.test.ts.
it('keeps the detailed-model instructions short enough for Ollama to resume from', () => {
  expect(DESIGN_SYSTEM.length).toBeLessThanOrEqual(6400)
})

// Found in review. Each was reproduced against the real kernel before it was fixed.
describe('editing a detailed model', () => {
  const pieces = (title: string) => EXAMPLES.find((e) => e.title.includes(title))!.pieces.map((p) => pieceSchema.parse(p))
  const mine = () => partSchema.parse({ id: 'mine', name: 'Mine', base: { kind: 'box', x: 5, y: 5, z: 5 }, placement: { mode: 'at', position: [150, 0, 0] } })
  const designWidth = () => {
    const b = session.built.filter((x) => x.id !== 'mine')
    return Math.max(...b.map((x) => x.bounds.max[0])) - Math.min(...b.map((x) => x.bounds.min[0]))
  }
  const ask2 = (text: string, selectedId: string | null) => agent.run(text, {
    model: 'qwen3.5:9b', bed: [256, 256, 256], unit: 'mm', selectedId, askQuestions: true, signal: new AbortController().signal, emit: (e) => events.push(e)
  })

  it('leaves parts the user added where they are', { timeout: 60_000 }, async () => {
    await ask('a car')
    await session.putParts([mine()])
    for (const color of ['red', 'blue']) {
      reply({ change: [{ id: 'roof', color }] })
      await ask(`make the roof ${color}`)
    }
    expect(session.built.find((b) => b.id === 'mine')!.bounds.min[2]).toBe(0)
    expect(Math.min(...session.built.map((b) => b.bounds.min[2]))).toBeCloseTo(0, 2)
  })

  it('keeps the user\'s parts when an edit also gives a size, and measures the design alone', { timeout: 60_000 }, async () => {
    await ask('a house')
    await session.putParts([mine()])
    reply({ size: { wide: 200 }, change: [{ id: 'roof', color: 'red' }] })
    await ask('make the roof red and the whole house 200 mm wide please')
    expect(part('mine')).toBeTruthy()
    expect(designWidth()).toBeCloseTo(200, 0)
  })

  it('refuses a size its pieces could not be read back at, and keeps working', { timeout: 60_000 }, async () => {
    await ask('a house')
    const before = session.doc
    await expect(ask('make it 6000 mm wide')).rejects.toThrow(/can't go past 3 m/)
    expect(session.doc).toBe(before)
    expect(largestScale(pieces('house'))).toBeGreaterThan(10)
    reply({ change: [{ id: 'chimney', color: 'blue' }] })
    await ask('make the chimney blue')
    expect(part('chimney').color).toBe('#4474a8')
  })

  it('does not take the size of a detail for the size of the model', { timeout: 60_000 }, async () => {
    reply({})
    await ask('a house with a 30 mm wide door')
    expect(designWidth()).toBeGreaterThan(100)
    expect(mentionsPiece('make the window on this wall twice as big', pieces('house'))).toBe(true)
    expect(mentionsPiece('make it twice as big', pieces('house'))).toBe(false)
  })

  it('changes what is there instead of starting over', () => {
    expect(replaces('make towers taller', pieces('castle'))).toBe(false)
    expect(replaces('make bed longer', pieces('pickup'))).toBe(false)
    expect(replaces('make me a car', pieces('house'))).toBe(true)
    expect(replaces('build a castle with a big door', pieces('house'))).toBe(true)
  })

  it('lets the AI change a piece the user edited by hand', { timeout: 60_000 }, async () => {
    await ask('a car')
    await session.putParts([{ ...part('roof'), color: '#123456' }])
    reply({ change: [{ id: 'roof', tall: 6 }] })
    await ask('make the roof 6 mm thick')
    expect(part('roof').base).toMatchObject({ z: 6 })
  })

  it('knows which piece is selected', { timeout: 60_000 }, async () => {
    expect(pieceOf('cab_roof', pieces('pickup'))?.id).toBe('cab_roof')
    expect(pieceOf('wheels_rim', pieces('pickup'))?.id).toBe('wheels')
    expect(pieceOf('wheels_spare', pieces('pickup'))).toBeUndefined()
    reply({})
    await ask('a pickup truck')
    reply({ change: [{ id: 'cab_roof', color: 'blue' }] })
    await ask2('make this blue', 'cab_roof')
    expect(stub.requests.at(-1).messages[1].content).toContain('SELECTED: cab_roof\n')
  })

  it('keeps sub-parts the user deleted deleted', { timeout: 60_000 }, async () => {
    await ask('a car')
    await session.deleteParts(['wheels_rim'])
    reply({ change: [{ id: 'roof', color: 'red' }] })
    await ask('make the roof red')
    expect(part('wheels')).toBeTruthy()
    expect(part('wheels_rim')).toBeUndefined()
    expect(part('wheels_hub')).toBeUndefined()
  })
})

describe('a request that only names an example', () => {
  const example = (word: string) => EXAMPLES.find((e) => e.words[0] === word)!
  it.each([['a house', 'house'], ['make me a robot', 'robot'], ['a castle 200 mm wide', 'castle'], ['Build a car, please.', 'car']])('%s needs no AI', (text, word) =>
    expect(onlyTheExample(text, example(word))).toBe(true))
  it.each([['a big castle', 'castle'], ['a red pickup truck', 'truck'], ['a house with a garage', 'house'], ['a police car', 'car'], ['a cat', 'dog']])('%s does', (text, word) =>
    expect(onlyTheExample(text, example(word))).toBe(false))

  it('shows the example straight away, at the size asked for, without asking the AI', { timeout: 60_000 }, async () => {
    await ask('a castle 200 mm wide')
    expect(stub.requests).toHaveLength(0)
    expect(extent(0)).toBeCloseTo(200, 0)
    expect(events).toContainEqual({ type: 'text', text: "Here's a castle. Tell me what to change." })
  })

  it('never answers "It\'s already a house" when the AI leaves a new example as it was', { timeout: 60_000 }, async () => {
    reply({ reply: "It's already a house." })
    await ask('a nice cosy house')
    expect(events).toContainEqual({ type: 'text', text: "Here's a two-storey house." })
  })
})

describe('what the AI may remove', () => {
  it('keeps the head of a kangaroo the AI resized and removed in the same reply', { timeout: 60_000 }, async () => {
    // qwen3.5's real answers for "a kangaroo": the closest example, then the changes.
    stub.replies.push({ raw: { closest: 'a standing dog, 100 mm long' } })
    reply({
      change: [{ id: 'body', tall: 65 }, { id: 'legs', tall: 70 }, { id: 'neck', tall: 15 }, { id: 'head', tall: 20 }, { id: 'muzzle', tall: 6 }, { id: 'nose', tall: 3 }, { id: 'eyes', tall: 4 }, { id: 'ears', tall: 10 }, { id: 'tail', tall: 80 }],
      remove: ['chest', 'neck', 'collar', 'head', 'muzzle', 'nose', 'eyes', 'ears'],
      add: [{ id: 'arms', shape: 'cylinder', wide: 6, deep: 6, tall: 25, on: 'body', sides: ['front'], at: [[30, 80], [70, 80]], color: 'tan' }],
      reply: "Here's your kangaroo."
    })
    await ask('a kangaroo')
    for (const id of ['head', 'ears', 'eyes', 'nose', 'arms']) expect(part(id), id).toBeTruthy()
    expect(part('collar')).toBeUndefined()
    expect(part('chest')).toBeUndefined()
  })

  it('removes a main piece only when the user asks for it', () => {
    const dog = EXAMPLES.find((e) => e.words[0] === 'dog')!.pieces.map((p) => pieceSchema.parse(p))
    const r = { change: [], remove: ['head', 'tail'] }
    expect(keptAnyway(r, dog, 'turn it into a cat')).toEqual(['tail'])
    expect(keptAnyway(r, dog, 'remove the head')).toEqual(['head', 'tail'])
    expect(keptAnyway({ change: [], remove: ['legs'] }, dog, 'a snake, without legs')).toEqual(['legs'])
  })
})
