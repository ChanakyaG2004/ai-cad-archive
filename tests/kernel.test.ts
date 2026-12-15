import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { build, exportModel } from '../src/main/kernel/build'
import { weldMesh } from '../src/main/kernel/threemf'
import { documentSchema, partSchema } from '../src/shared/schema'

const doc = (...parts: unknown[]) => documentSchema.parse({ format: 'ai-cad', version: 1, parts })
const one = async (base: unknown, features: unknown[] = [], extra = {}) =>
  (await build(doc({ id: 'p', name: 'P', base, features, ...extra })))[0]
const cube = { kind: 'box', x: 10, y: 10, z: 10 }

/** Every edge of a printable mesh is used exactly once in each direction. */
function openEdges(mesh: { vertices: number[]; triangles: number[] }): number {
  const seen = new Map<string, number>()
  for (let i = 0; i < mesh.triangles.length; i += 3) {
    const t = mesh.triangles.slice(i, i + 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k], t[(k + 1) % 3]]
      const key = a < b ? `${a},${b}` : `${b},${a}`
      seen.set(key, (seen.get(key) ?? 0) + (a < b ? 1 : -1))
    }
  }
  return [...seen.values()].filter((n) => n !== 0).length
}

function stlMesh(stl: Uint8Array) {
  const view = new DataView(stl.buffer, stl.byteOffset)
  const count = view.getUint32(80, true)
  const vertices: number[] = []
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 9; k++) vertices.push(view.getFloat32(84 + t * 50 + 12 + k * 4, true))
  return weldMesh({ vertices, triangles: vertices.filter((_, i) => i % 3 === 0).map((_, i) => i) })
}

const bars = () => doc(
  { id: 'bottom', name: 'Bottom', base: { kind: 'box', x: '2 ft', y: '1 ft', z: '1 in' } },
  { id: 'top', name: 'Top', base: { kind: 'box', x: '1 ft', y: '2 ft', z: '1 in' }, placement: { mode: 'against', target: 'bottom', side: 'top' } }
)

describe('the original request: one bar on top of another', () => {
  it('is exact', async () => {
    const [bottom, top] = await build(bars())
    expect(bottom.bounds).toEqual({ min: [-304.8, -152.4, 0], max: [304.8, 152.4, 25.4] })
    expect(top.bounds).toEqual({ min: [-152.4, -304.8, 25.4], max: [152.4, 304.8, 50.8] })
  })
  it('keeps the top bar on top when the bottom one gets thicker', async () => {
    const d = bars()
    d.parts[0].base = { kind: 'box', x: 609.6, y: 304.8, z: 60 }
    expect((await build(d))[1].bounds.min[2]).toBe(60)
  })
  it('works whatever order the parts are listed in', async () => {
    const d = bars()
    d.parts.reverse()
    expect((await build(d)).map((p) => p.id)).toEqual(['top', 'bottom'])
  })
})

describe('shapes', () => {
  it.each([
    ['cylinder', { kind: 'cylinder', d: 10, h: 20 }, Math.PI * 25 * 20],
    ['cone', { kind: 'cone', d1: 10, d2: 0, h: 12 }, (Math.PI * 25 * 12) / 3],
    ['sphere', { kind: 'sphere', d: 10 }, (4 / 3) * Math.PI * 125],
    ['hexagon', { kind: 'prism', sides: 6, across: 10, h: 5 }, 50 * Math.sqrt(3) * 5],
    ['angle', { kind: 'angle', x: 40, y: 20, z: 30, t: 4 }, (40 + 26) * 4 * 20],
    ['channel', { kind: 'channel', x: 30, y: 100, z: 20, t: 3 }, 19200],
    ['gable', { kind: 'gable', x: 40, y: 20, z: 10 }, 4000],
    ['gable the other way', { kind: 'gable', x: 40, y: 20, z: 10, ridge: 'y' }, 4000],
    ['wedge', { kind: 'wedge', x: 40, y: 20, z: 10 }, 4000],
    ['frustum', { kind: 'taper', x: 20, y: 20, z: 12, topX: 10, topY: 10 }, 2800],
    ['half ball', { kind: 'dome', d: 20, h: 10 }, (2 / 3) * Math.PI * 1000],
    ['shallow dome', { kind: 'dome', d: 20, h: 4 }, (Math.PI * 4 * (300 + 16)) / 6],
    ['tall dome', { kind: 'dome', d: 20, h: 25 }, Math.PI * 100 * 15 + (2 / 3) * Math.PI * 1000],
    ['arch', { kind: 'arch', x: 10, y: 4, z: 20 }, (10 * 15 + Math.PI * 12.5) * 4],
    ['L profile', { kind: 'extrude', points: [[0, 0], [20, 0], [20, 5], [5, 5], [5, 20], [0, 20]], h: 10 }, 1750],
    ['clockwise profile', { kind: 'extrude', points: [[0, 0], [0, 10], [10, 10], [10, 0]], h: 10 }, 1000],
    ['revolved ring', { kind: 'revolve', points: [[5, 0], [10, 0], [10, 4], [5, 4]] }, Math.PI * 75 * 4]
  ])('%s has the right volume and sits on the bed', async (_n, base, volume) => {
    const p = await one(base)
    expect(p.volume).toBeCloseTo(volume as number, 3)
    expect(p.bounds.min[2]).toBe(0)
  })
})

describe('features', () => {
  it('drills a hole from every face', async () => {
    for (const face of ['top', 'bottom', 'left', 'right', 'front', 'back']) {
      const p = await one(cube, [{ type: 'hole', face, d: 4, depth: 5 }])
      expect(p.volume, face).toBeCloseTo(1000 - Math.PI * 4 * 5, 3)
    }
  })
  it('countersinks from every face', async () => {
    const sink = (Math.PI / 3) * (4 ** 3 - 2 ** 3) // cone frustum at 90 degrees, r 4 to 2
    const expected = 1000 - Math.PI * 4 * 10 - (sink - Math.PI * 4 * 2)
    for (const face of ['top', 'bottom', 'left', 'right', 'front', 'back']) {
      const p = await one(cube, [{ type: 'hole', face, d: 4, countersink: { d: 8 } }])
      expect(p.volume, face).toBeCloseTo(expected, 3)
    }
  })
  it('counterbores and repeats in a grid', async () => {
    const p = await one({ kind: 'box', x: 60, y: 40, z: 10 }, [
      { type: 'hole', face: 'top', d: 3, counterbore: { d: 6, depth: 3 }, repeat: { kind: 'grid', nx: 2, ny: 2, dx: 40, dy: 20 } }
    ])
    expect(p.volume).toBeCloseTo(24000 - 4 * Math.PI * (9 * 3 + 2.25 * 7), 3)
  })
  it('repeats around a circle', async () => {
    const p = await one({ kind: 'cylinder', d: 50, h: 5 }, [
      { type: 'hole', face: 'top', u: 18, d: 4, repeat: { kind: 'circular', count: 6 } }
    ])
    expect(p.volume).toBeCloseTo(Math.PI * 5 * (625 - 6 * 4), 3)
  })
  it('puts a bolt circle at the given diameter', async () => {
    const hole = (repeat: unknown) => one({ kind: 'cylinder', d: 50, h: 5 }, [{ type: 'hole', face: 'top', d: 4, repeat }])
    expect((await hole({ kind: 'circular', count: 6, circleD: 36 })).volume).toBeCloseTo(Math.PI * 5 * (625 - 6 * 4), 3)
    await expect(hole({ kind: 'circular', count: 6 })).rejects.toThrow(/give "repeat" a circleD/)
  })
  it('centres angles and channels', async () => {
    for (const kind of ['angle', 'channel'])
      expect((await one({ kind, x: 40, y: 20, z: 30, t: 4 })).bounds).toEqual({ min: [-20, -10, 0], max: [20, 10, 30] })
  })
  it('shells each side', async () => {
    for (const open of ['top', 'bottom', 'left', 'right', 'front', 'back']) {
      const p = await one({ kind: 'box', x: 20, y: 20, z: 20 }, [{ type: 'shell', thickness: 2, open }])
      expect(p.volume, open).toBeCloseTo(8000 - 16 * 16 * 18, 3)
    }
  })
  it('fillets and chamfers selected edges', async () => {
    const f = await one(cube, [{ type: 'fillet', radius: 2, edges: 'vertical' }])
    expect(f.volume).toBeCloseTo(1000 - (4 - Math.PI) * 4 * 10, 3)
    const c = await one(cube, [{ type: 'chamfer', size: 1, edges: 'top' }])
    expect(c.volume).toBeLessThan(1000)
    expect(c.bounds.max[2]).toBe(10)
  })
  it('flags disconnected pieces', async () => {
    expect((await one(cube, [{ type: 'add', shape: cube, at: [50, 0, 0] }])).pieces).toBe(2)
  })
})

describe('bad requests fail with an explanation instead of bad geometry', () => {
  it.each([
    ['oversized fillet', [{ type: 'fillet', radius: 8, edges: 'all' }], /radius is probably too large/],
    ['oversized chamfer', [{ type: 'chamfer', size: 30, edges: 'top' }], /chamfer\) failed/],
    ['overlapping hole copies', [{ type: 'hole', face: 'top', d: 4, repeat: { kind: 'grid', nx: 2, ny: 1, dx: 0.1, dy: 40 } }], /closer together than the hole is wide/],
    ['hole that misses', [{ type: 'hole', face: 'top', u: 100, d: 3 }], /breaks out of the edge/],
    ['hole half off the edge', [{ type: 'hole', face: 'top', u: 5, d: 3 }], /within 3.5 mm \(u\)/],
    ['cut that misses', [{ type: 'cut', shape: { kind: 'cylinder', d: 3, h: 20 }, at: [100, 0, 0] }], /misses the material/],
    ['cut that eats everything', [{ type: 'cut', shape: { kind: 'box', x: 50, y: 50, z: 50 }, at: [0, 0, -5] }], /no solid material/],
    ['walls too thick', [{ type: 'shell', thickness: 9, open: 'top' }], /shell\) failed/],
    ['add with no effect', [{ type: 'add', shape: { kind: 'box', x: 2, y: 2, z: 2 }, at: [0, 0, 3] }], /adds nothing/]
  ])('%s', async (_n, features, message) => {
    await expect(one(cube, features)).rejects.toThrow(message)
  })
  it('self-crossing outline', async () => {
    await expect(one({ kind: 'extrude', points: [[0, 0], [10, 10], [10, 0], [0, 12]], h: 5 })).rejects.toThrow(/crosses itself/)
  })
  it('missing and circular placement targets', async () => {
    const at = (id: string, target: string) => ({ id, name: id, base: cube, placement: { mode: 'against', target, side: 'top' } })
    await expect(build(doc(at('a', 'nope')))).rejects.toThrow(/doesn't exist/)
    await expect(build(doc(at('a', 'b'), at('b', 'a')))).rejects.toThrow(/loop/)
  })
  it('the schema rejects nonsense sizes', () => {
    for (const x of [0, -5, 'wide', NaN])
      expect(partSchema.safeParse({ id: 'a', name: 'a', base: { ...cube, x } }).success).toBe(false)
  })
  it('keeps working after failures', async () => {
    expect((await one(cube)).volume).toBeCloseTo(1000, 6)
  })
})

describe('attaching to sides', () => {
  const body = { id: 'body', name: 'Body', base: { kind: 'box', x: 100, y: 60, z: 50 } }
  const on = (extra: object, base: object = { kind: 'box', x: 10, y: 2, z: 20 }) =>
    ({ id: 'bit', name: 'Bit', base, placement: { mode: 'face', target: 'body', ...extra } })
  it('0, 50 and 100 percent mean flush, centred, flush, seen facing each side', async () => {
    const at = async (side: string, a: number[]) => (await build(doc(body, on({ sides: [side], at: [a] }))))[1].bounds
    expect(await at('front', [0, 0])).toEqual({ min: [-50, -32, 0], max: [-40, -30, 20] })
    expect(await at('front', [100, 100])).toEqual({ min: [40, -32, 30], max: [50, -30, 50] })
    expect(await at('right', [0, 0])).toEqual({ min: [50, -30, 0], max: [52, -20, 20] })
    expect(await at('back', [0, 0])).toEqual({ min: [40, 30, 0], max: [50, 32, 20] })
    expect(await at('left', [0, 0])).toEqual({ min: [-52, 20, 0], max: [-50, 30, 20] })
    expect(await at('top', [50, 0])).toEqual({ min: [-5, -30, 50], max: [5, -28, 70] })
  })
  it('repeats for every side, position and copy of the target', async () => {
    const d = doc(body, on({ sides: ['front', 'back'], at: [[10, 50], [50, 50], [90, 50]] }),
      { id: 'knob', name: 'Knob', base: { kind: 'sphere', d: 1 }, placement: { mode: 'face', target: 'bit', sides: ['front'] } })
    const b = await build(d)
    expect(b.map((p) => p.copies)).toEqual([1, 6, 6])
    expect(b[1].volume).toBeCloseTo(6 * 400, 3)
  })
  it('cuts into its target and disappears', async () => {
    const b = await build(doc(body, { ...on({ sides: ['front', 'left'] }), cut: true }))
    expect(b).toHaveLength(1)
    expect(b[0].volume).toBeCloseTo(300000 - 2 * 10 * 20 * 1.99, 1)
  })
  it('a cut into a curve leaves no skin over the opening', async () => {
    const can = { id: 'body', name: 'Can', base: { kind: 'cylinder', d: 40, h: 50 } }
    const [b] = await build(doc(can, { ...on({ sides: ['front'] }, { kind: 'box', x: 20, y: 3, z: 10 }), cut: true }))
    // Nothing of the can may remain in front of the opening.
    const inFront = Array.from({ length: b.positions.length / 3 }, (_, i) => Array.from(b.positions.slice(i * 3, i * 3 + 3)))
      .filter(([x, y, z]) => Math.abs(x) < 9 && y < -18 && z > 21 && z < 29)
    expect(inFront).toEqual([])
    expect(b.pieces).toBe(1)
  })
  it('settles onto slopes and curves', async () => {
    const roof = { id: 'body', name: 'Roof', base: { kind: 'gable', x: 100, y: 60, z: 30 } }
    const chimney = (await build(doc(roof, on({ sides: ['top'], at: [[50, 80]] }, { kind: 'box', x: 8, y: 8, z: 30 }))))[1].bounds
    // Its far edge is at y = 30 - 10.4 + ..., where the roof has dropped; the base must be at or below the slope there.
    expect(chimney.min[2]).toBeLessThanOrEqual(30 - chimney.max[1] + 0.5)
    expect(chimney.max[2]).toBeGreaterThan(30)
    const can = { id: 'body', name: 'Can', base: { kind: 'cylinder', d: 40, h: 50 } }
    const badge = (await build(doc(can, on({ sides: ['front'] }, { kind: 'box', x: 30, y: 2, z: 10 }))))[1].bounds
    expect(badge.min[1]).toBeLessThan(-20)
  })
  it('follows its target and explains mistakes', async () => {
    const big = { ...body, base: { kind: 'box', x: 100, y: 80, z: 50 } }
    expect((await build(doc(big, on({ sides: ['front'] }))))[1].bounds.max[1]).toBe(-40)
    await expect(build(doc({ ...on({ sides: ['top'] }), id: 'a' }))).rejects.toThrow(/doesn't exist/)
    await expect(build(doc({ ...body, cut: true }))).rejects.toThrow(/must be attached/)
  })
  it('exports copies as one watertight solid', async () => {
    const d = doc(body, on({ sides: ['front', 'back'], at: [[10, 50], [90, 50]] }), { ...on({ sides: ['top'] }, { kind: 'cylinder', d: 10, h: 5 }), id: 'hole', cut: true })
    expect(openEdges(stlMesh(await exportModel(d, 'stl', null)))).toBe(0)
  })
})

describe('export', () => {
  const plate = () => doc(
    { id: 'a', name: 'Plate <1>', base: { kind: 'box', x: 40, y: 40, z: 5 }, features: [
      { type: 'fillet', radius: 4, edges: 'vertical' }, { type: 'hole', face: 'top', d: 5, countersink: { d: 9 } }] },
    { id: 'b', name: 'Post', base: { kind: 'cylinder', d: 8, h: 20 }, placement: { mode: 'against', target: 'a', side: 'top', offset: [12, 0, 0] } }
  )
  it('STL is one watertight solid at the right size', async () => {
    const mesh = stlMesh(await exportModel(plate(), 'stl', null))
    expect(mesh.triangles.length).toBeGreaterThan(300)
    expect(openEdges(mesh)).toBe(0)
    expect(Math.max(...mesh.vertices.filter((_, i) => i % 3 === 2))).toBeCloseTo(25, 4)
  })
  it('STL can export a single part', async () => {
    const mesh = stlMesh(await exportModel(plate(), 'stl', ['a']))
    expect(Math.max(...mesh.vertices.filter((_, i) => i % 3 === 2))).toBeCloseTo(5, 4)
  })
  it('3MF keeps parts separate, named, and watertight', async () => {
    const xml = strFromU8(unzipSync(await exportModel(plate(), '3mf', null))['3D/3dmodel.model'])
    expect(xml).toContain('name="Plate &lt;1&gt;"')
    const objects = xml.split('<object ').slice(1)
    expect(objects).toHaveLength(2)
    for (const o of objects) {
      const triangles = [...o.matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].flatMap((m) => m.slice(1).map(Number))
      expect(openEdges({ vertices: [], triangles })).toBe(0)
    }
  })
  it('3MF and STEP carry the colour of each part', async () => {
    const d = plate()
    d.parts[0].color = '#b5402f'
    d.parts[1].color = '#4474a8'
    const xml = strFromU8(unzipSync(await exportModel(d, '3mf', null))['3D/3dmodel.model'])
    expect(xml).toContain('<basematerials id="1"><base name="Color 1" displaycolor="#B5402FFF"/><base name="Color 2" displaycolor="#4474A8FF"/></basematerials>')
    expect(xml).toMatch(/name="Post" type="model" pid="1" pindex="1"/)
    // Every object an item builds must exist.
    const ids = [...xml.matchAll(/<object id="(\d+)"/g)].map((m) => m[1])
    expect([...xml.matchAll(/objectid="(\d+)"/g)].map((m) => m[1])).toEqual(ids)
    const step = new TextDecoder().decode(await exportModel(d, 'step', null))
    expect(step).toMatch(/COLOUR_RGB/)
  })
  it('STEP names parts and uses millimetres', async () => {
    const text = new TextDecoder().decode(await exportModel(plate(), 'step', null))
    expect(text).toContain('ISO-10303-21')
    expect(text).toContain('Post')
    expect(text).toMatch(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/)
  })
  it('refuses an empty model', async () => {
    await expect(exportModel(doc(), 'stl', null)).rejects.toThrow(/nothing to export/)
  })
})
