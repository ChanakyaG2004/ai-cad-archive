// Scores a real Ollama model:  EVAL_MODEL=qwen3.5:9b npx vitest run tests/local-ai.test.ts
import { appendFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { build, exportModel } from '../src/main/kernel/build'
import { LocalAgent } from '../src/main/local-agent'
import { Session } from '../src/main/session'
import { partSchema } from '../src/shared/schema'
import { sizeOf } from '../src/shared/printability'

const model = process.env.EVAL_MODEL
const cube = (id = 'block', s = 20) => ({ id, name: id, base: { kind: 'box', x: s, y: s, z: s } })
const near = (a: number, b: number, tolerance = 0.02) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(Math.abs(b) * tolerance + 0.01)
const sizes = (s: Session, i = 0) => sizeOf(s.built[i]).map((n) => Math.round(n * 100) / 100)
const sorted = (n: number[]) => [...n].sort((a, b) => a - b)

const CASES: [string, unknown[], string, (s: Session) => void][] = [
  ['bars', [], 'A 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar', (s) => {
    expect(s.built).toHaveLength(2)
    const [bottom, top] = [...s.built].sort((a, b) => a.bounds.min[2] - b.bounds.min[2])
    expect(sizeOf(bottom).slice(0, 2).map(Math.round)).toEqual([610, 305])
    expect(sizeOf(top).slice(0, 2).map(Math.round)).toEqual([305, 610])
    near(top.bounds.min[2], bottom.bounds.max[2])
  }],
  ['open box', [], 'A 60 mm square box, 30 mm tall, open on top with 2 mm walls', (s) => {
    expect(sizes(s)).toEqual([60, 60, 30]); near(s.built[0].volume, 60 * 60 * 30 - 56 * 56 * 28)
  }],
  ['tube', [], 'cylinder 20mm diameter 50mm tall with an 8mm hole all the way through the middle', (s) => {
    expect(s.built).toHaveLength(1); near(s.built[0].volume, Math.PI * 50 * (100 - 16))
  }],
  ['washer', [], 'make a washer, 3/4 inch outside, 1/4 inch hole, 1/8 inch thick', (s) => {
    near(s.built[0].volume, Math.PI * 3.175 * (9.525 ** 2 - 3.175 ** 2))
  }],
  ['four holes', [], 'A plate 80 by 40 and 5 thick with an M3 clearance hole near each corner', (s) => {
    expect(sizes(s)).toEqual([80, 40, 5]); near(s.built[0].volume, 16000 - 4 * Math.PI * 1.7 ** 2 * 5, 0.003)
  }],
  ['L bracket', [], 'An L bracket, both legs 40 mm long, 20 mm wide, 4 mm thick', (s) => {
    expect(s.built).toHaveLength(1); near(s.built[0].volume, 6080); expect(sorted(sizes(s))).toEqual([20, 40, 40])
  }],
  ['ball on block', [], 'put a 15mm ball on top of a 30mm cube', (s) => {
    expect(s.built).toHaveLength(2)
    const [a, b] = [...s.built].sort((x, y) => x.bounds.min[2] - y.bounds.min[2])
    near(a.volume, 27000); near(b.bounds.min[2], 30, 0.05); near(sizeOf(b)[0], 15)
  }],
  ['taller', [cube()], 'make this 5 mm taller', (s) => expect(sizes(s)).toEqual([20, 20, 25])],
  ['round edges', [cube()], 'round the vertical edges by 3mm', (s) => near(s.built[0].volume, 8000 - (4 - Math.PI) * 9 * 20, 0.002)],
  ['add beside', [cube()], 'add a 10mm cube touching the right side of it', (s) => {
    expect(s.built).toHaveLength(2); near(s.built[0].volume, 8000)
    expect(s.built[1].bounds.min[0]).toBe(10); near(s.built[1].volume, 1000)
  }],
  ['move', [cube()], 'move it 30 mm to the left', (s) => expect(s.built[0].bounds.min[0]).toBe(-40)],
  ['delete', [cube('block'), { ...cube('post', 5), placement: { mode: 'at', position: [40, 0, 0] } }], 'get rid of the post', (s) =>
    expect(s.built.map((b) => b.id)).toEqual(['block'])],
  ['edit keeps features', [{ ...cube(), features: [{ type: 'hole', face: 'top', d: 6 }] }], 'change the hole to 8 mm', (s) =>
    near(s.built[0].volume, 8000 - Math.PI * 16 * 20, 0.002)]
]

const MORE: typeof CASES = [
  ['ring', [], 'a ring 30 mm outside diameter, 24 mm inside, 6 mm tall', (s) => near(s.built[0].volume, Math.PI * 6 * (225 - 144))],
  ['nut blank', [], 'hex nut blank, 13 mm across flats, 8 mm thick, 8.5 mm hole', (s) =>
    near(s.built[0].volume, (Math.sqrt(3) / 2) * 169 * 8 - Math.PI * 4.25 ** 2 * 8)],
  ['knob', [], 'a round knob 40 mm wide and 15 mm tall with a 2 mm chamfer on the top edge', (s) => {
    expect(sizes(s)).toEqual([40, 40, 15]); near(s.built[0].volume, Math.PI * (400 * 13 + (2 * (400 + 360 + 324)) / 3))
  }],
  ['U channel', [], 'U-shaped channel, 30 mm wide, 20 mm tall, 100 mm long, 3 mm walls', (s) => {
    expect(s.built).toHaveLength(1); expect(sorted(sizes(s))).toEqual([20, 30, 100]); near(s.built[0].volume, 19200)
  }],
  ['tray', [], 'tray 160 by 80 and 12 high, 2 mm walls, with the vertical corners rounded 6 mm', (s) => {
    expect(sizes(s)).toEqual([160, 80, 12])
    const c = 4 - Math.PI
    near(s.built[0].volume, (160 * 80 - c * 36) * 12 - (156 * 76 - c * 16) * 10)
  }],
  ['bolt circle', [], 'disc 2 inches across and 1/4 inch thick with six 5 mm holes evenly spaced on a 35 mm circle', (s) =>
    near(s.built[0].volume, Math.PI * 6.35 * (25.4 ** 2 - 6 * 6.25), 0.005)],
  ['stack', [], 'stack three cylinders, 40, 30 and 20 mm diameter from the bottom up, each 10 mm tall', (s) => {
    near(s.built.reduce((v, b) => v + b.volume, 0), Math.PI * 10 * (400 + 225 + 100))
    near(Math.max(...s.built.map((b) => b.bounds.max[2])), 30)
  }],
  ['thicker lid', [{ id: 'lid', name: 'lid', base: { kind: 'box', x: 50, y: 50, z: 3 }, placement: { mode: 'against', target: 'body', side: 'top' } }, cube('body', 50)],
    'make the lid twice as thick', (s) => {
      expect(sizeOf(s.built.find((b) => b.id === 'lid')!)).toEqual([50, 50, 6]); near(s.built.find((b) => b.id === 'lid')!.bounds.min[2], 50)
    }],
  ['front hole', [cube()], 'put a 4 mm hole, 10 mm deep, in the middle of the front face', (s) => {
    near(s.built[0].volume, 8000 - Math.PI * 4 * 10, 0.0005)
    expect(s.doc.parts[0].features[0]).toMatchObject({ type: 'hole', face: 'front' })
  }]
]

// Written after the last prompt change. Never tune against these; they show how well it generalises.
const HELD_OUT: typeof CASES = [
  ['flange', [], 'a flange 60 mm in diameter, 8 mm thick, with a 20 mm bore and four 5.5 mm holes on a 44 mm bolt circle', (s) =>
    near(s.built[0].volume, Math.PI * 8 * (900 - 100 - 4 * 2.75 ** 2), 0.003)],
  ['angle', [], 'angle bracket with a 50 mm base and a 30 mm upright, 25 mm long and 3 mm thick', (s) => {
    expect(s.built).toHaveLength(1); near(s.built[0].volume, (50 + 27) * 3 * 25)
  }],
  ['cable channel', [], 'cable channel, 12 mm wide, 10 mm high, 80 mm long, 1.5 mm thick', (s) => near(s.built[0].volume, (12 * 10 - 9 * 8.5) * 80)],
  ['front to back', [], '25 mm cube with a 10 mm hole going from front to back', (s) => {
    near(s.built[0].volume, 15625 - Math.PI * 625, 0.003)
    expect(['front', 'back']).toContain((s.doc.parts[0].features[0] as { face?: string }).face)
  }],
  ['half height', [cube()], 'make it half as tall', (s) => expect(sizes(s)).toEqual([20, 20, 10])],
  ['cone', [], 'a cone 30 mm across at the bottom, 10 mm at the top, 40 mm tall', (s) => near(s.built[0].volume, (Math.PI * 40 * (225 + 75 + 25)) / 3)],
  ['octagon', [], 'an octagonal post 20 mm across the flats and 60 mm tall', (s) => near(s.built[0].volume, 8 * 100 * Math.tan(Math.PI / 8) * 60)],
  ['post on plate', [], 'a 10 by 10 by 50 tall post in the middle of a 60 mm square base that is 4 mm thick', (s) => {
    near(s.built.reduce((v, b) => v + b.volume, 0), 14400 + 5000); near(Math.max(...s.built.map((b) => b.bounds.max[2])), 54)
  }],
  ['hole in edited part', [{ ...cube('plate'), base: { kind: 'box', x: 60, y: 30, z: 5 } }], 'add two 4 mm holes, 40 mm apart, along its length', (s) =>
    near(s.built[0].volume, 9000 - 2 * Math.PI * 4 * 5, 0.003)],
  ['swap', [cube()], 'turn this into a cylinder with the same width and height', (s) => near(s.built[0].volume, Math.PI * 100 * 20)]
]

// Record why attempts failed; the app only tells the model.
const log = (text: string) => appendFileSync(process.env.EVAL_LOG ?? '/dev/stdout', text)
const realFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/api/chat')) {
    const { messages } = JSON.parse(String(init!.body))
    if (messages.length > 2) {
      log(`   retry because: ${messages.at(-1).content.split('\n').slice(1, 4).join(' | ')}\n   sent: ${messages.at(-2).content.replace(/\s+/g, ' ').slice(0, 900)}\n`)
    }
  }
  return realFetch(url, init)
}

const twoPosts = [{ ...cube('left_post', 10), placement: { mode: 'at', position: [-30, 0, 0] } }, { ...cube('right_post', 10), placement: { mode: 'at', position: [30, 0, 0] } }]
// [name, starting parts, selected, request, then optionally an answer and what it should build]
type AskCase = [string, unknown[], string | null, string, string?, ((s: Session) => void)?]
const SHOULD_ASK: AskCase[] = [
  ['box', [], null, 'make a box', '50 mm on every side', (s) => expect(sizes(s)).toEqual([50, 50, 50])],
  ['bigger', [cube()], 'block', 'make it bigger', 'twice as big in every direction', (s) => expect(sizes(s)).toEqual([40, 40, 40])],
  ['which post', twoPosts, null, 'make the post 5 mm taller', 'the left one', (s) => expect(s.built.map((b) => sizeOf(b)[2])).toEqual([15, 10])],
  ['hook', [], null, 'I need a hook']
]
// Not for tuning, like HELD_OUT.
const SHOULD_ASK_HELD_OUT: AskCase[] = [
  ['cylinder', [], null, 'make me a cylinder', '20 mm across and 40 tall', (s) => near(s.built[0].volume, Math.PI * 100 * 40)],
  ['thinner', [{ ...cube('plate'), base: { kind: 'box', x: 60, y: 60, z: 10 } }], 'plate', 'make this thinner', '6 mm', (s) => expect(sizes(s)).toEqual([60, 60, 6])],
  ['bracket', [], null, 'design a bracket'],
  ['which to delete', twoPosts, null, 'delete the post', 'the right one', (s) => expect(s.built.map((b) => b.id)).toEqual(['left_post'])],
  ['hole size', [{ ...cube(), features: [{ type: 'hole', face: 'top', d: 6 }] }], 'block', 'change the hole size', '9 mm', (s) => near(s.built[0].volume, 8000 - Math.PI * 4.5 ** 2 * 20, 0.002)]
]
const SHOULD_NOT_ASK: typeof CASES = [
  ['disc', [], 'a 50 mm disc', (s) => near(sizeOf(s.built[0])[0], 50)],
  ['hole', [cube()], 'put a hole through the middle', (s) => expect(s.built[0].volume).toBeLessThan(7999)],
  ['rounded cube', [], 'a 40 mm cube with rounded edges', (s) => expect(s.built[0].volume).toBeLessThan(63999)],
  ['shelf', [], 'a shelf 200 mm long and 80 mm deep', (s) => expect(sorted(sizes(s)).slice(1)).toEqual([80, 200])]
]

describe.skipIf(!model)('asking', () => {
  it.each([...SHOULD_ASK, ...SHOULD_ASK_HELD_OUT.map((c) => [`held-out ${c[0]}`, ...c.slice(1)] as AskCase)])('ask: %s', { timeout: 200_000 }, async (name, start, selectedId, prompt, answer, verify) => {
    const session = new Session({ build, exportModel }, () => {})
    if (start.length) await session.putParts(start.map((p) => partSchema.parse(p)))
    const before = session.doc
    const agent = new LocalAgent(session)
    const questions: string[] = []
    await agent.prepare(model!)
    const say = (text: string) => agent.run(text, {
      model: model!, bed: [256, 256, 256], unit: 'mm', askQuestions: true, signal: new AbortController().signal, selectedId,
      emit: (e) => { if (e.type === 'question') questions.push(`${e.text} ${JSON.stringify(e.options)}`) }
    })
    try {
      await say(prompt)
      expect(questions).toHaveLength(1)
      expect(session.doc).toBe(before)
      if (answer) { await say(answer); verify!(session) }
    } finally {
      log(`[ask: ${name}] 0s: ${questions.join(' || ') || 'DID NOT ASK'}\n   ${JSON.stringify(session.doc.parts)}\n`)
    }
  })
})

describe.skipIf(!model)(`real model ${model}`, () => {
  it.each([...CASES, ...MORE, ...SHOULD_NOT_ASK, ...HELD_OUT.map((c) => [`held-out: ${c[0]}`, c[1], c[2], c[3]] as typeof c)])('%s', { timeout: 400_000 }, async (_name, start, prompt, verify) => {
    const session = new Session({ build, exportModel }, () => {})
    if (start.length) await session.putParts(start.map((p) => partSchema.parse(p)))
    let said = ''
    const agent = new LocalAgent(session)
    const p = Date.now()
    await agent.prepare(model!) // as the app does before anyone asks
    const t = Date.now()
    try {
      await agent.run(prompt, {
        model: model!, bed: [256, 256, 256], unit: 'mm', askQuestions: true, signal: new AbortController().signal,
        selectedId: start.length ? (start[0] as { id: string }).id : null,
        emit: (e) => { said += e.type === 'question' ? ` ASKED: ${e.text}` : e.type === 'assumptions' ? ` ${JSON.stringify(e.items)}` : e.type === 'text' || /again/.test(e.text) ? ` ${e.text}` : '' }
      })
      verify(session)
    } finally {
      log(`[${_name}] ${((Date.now() - t) / 1000).toFixed(0)}s (prepared in ${((t - p) / 1000).toFixed(0)}s):${said}\n   ${JSON.stringify(session.doc.parts)}\n`)
    }
  })
})
