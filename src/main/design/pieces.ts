import { z } from 'zod'
import { FACES, partSchema, type Part } from '../../shared/schema'

/**
 * How the AI describes complex things. It never works with coordinates: each piece is
 * attached to another piece, sized as you'd see it facing that side, and placed in percent.
 * One piece can become several parts, so "window" brings its own frame, bars and glass.
 */
export const COLORS = {
  white: '#f2f0ea', cream: '#e6d9b8', gray: '#9aa1a6', dark_gray: '#4c5358', black: '#25282b', brown: '#7a5236', tan: '#c2a077',
  red: '#b5402f', orange: '#dd7a32', yellow: '#e5bd45', green: '#5b8a52', dark_green: '#35573c', blue: '#4474a8', light_blue: '#a9cfe2', pink: '#dc9fae'
} as const
type Color = keyof typeof COLORS

export const SHAPES = [
  'box', 'cylinder', 'wheel', 'bar', 'cone', 'ball', 'dome', 'pyramid', 'taper', 'roof', 'roof_end', 'ramp', 'arch', 'hexagon', 'nose', 'spike', 'fin', 'prow',
  'window', 'door', 'tire', 'stairs', 'column', 'fence', 'battlements'
] as const

/** Extra parts some shapes bring with them, named `${piece}_${name}`. Keep in step with shapes() below. */
export const SUB_PARTS = ['glass', 'leaf', 'knob', 'rim', 'hub'] as const

/** Limits on a piece's own numbers. Scaling a design must stay inside them, or the piece can't be read back. */
export const LIMITS = { mm: 3000, round: 500, hollow: 100, sink: 500 }
const mm = z.number().min(0.4).max(LIMITS.mm)
const color = z.enum(Object.keys(COLORS) as [Color, ...Color[]])
export const pieceSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,40}$/, 'use lower case letters, digits and _'),
  shape: z.enum(SHAPES),
  wide: mm, deep: mm, tall: mm,
  on: z.string(),
  sides: z.array(z.enum(FACES)).min(1).max(6).default(() => ['top' as const]),
  at: z.array(z.tuple([z.number(), z.number()])).min(1).max(60).default(() => [[50, 50] as [number, number]]),
  color,
  color2: color.optional(),
  cut: z.boolean().optional(),
  lines: z.enum(['across', 'up']).optional(),
  round: z.number().min(0).max(LIMITS.round).optional(),
  hollow: z.number().min(0).max(LIMITS.hollow).optional(),
  top: z.number().min(0).max(300).optional(),
  sink: z.number().min(-LIMITS.sink).max(LIMITS.sink).optional()
})
export type Piece = z.output<typeof pieceSchema>

const title = (id: string) => id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
const r2 = (n: number) => Math.round(n * 100) / 100

interface Built { suffix?: string; base: unknown; features?: unknown[]; rotate?: number[]; color?: Color; on?: string; at?: [number, number][]; sides?: string[]; sink?: number }
const box = (x: number, y: number, z: number) => ({ kind: 'box', x: r2(x), y: r2(y), z: r2(z) })
const add = (shape: unknown, at: number[], repeat?: unknown) => ({ type: 'add', shape, at: at.map(r2), ...(repeat ? { repeat } : {}) })
const cut = (shape: unknown, at: number[], repeat?: unknown) => ({ type: 'cut', shape, at: at.map(r2), ...(repeat ? { repeat } : {}) })
/** An outline seen from the side, (front to back, up), running left to right. */
const SIDE_ON = [90, 0, 90]
const END_ON = [90, 0, 0]

/** A pitched roof with rows of shingles and a thin board along the eaves. */
function shingled(span: number, length: number, height: number, rotate: number[]): Built {
  const half = span / 2
  const board = Math.min(1.6, height * 0.15)
  const rise = height - board
  const slope = Math.hypot(half, rise)
  const rows = clamp(Math.round(slope / 5), 3, 14)
  const thick = clamp(slope / rows / 5, 0.5, 1.2)
  const [nx, nz] = [rise / slope, half / slope]
  const right: [number, number][] = [[half, 0], [half, board]]
  for (let i = 0; i < rows; i++) {
    const [a, b] = [i / rows, (i + 1) / rows]
    right.push([half * (1 - a) + nx * thick, board + rise * a + nz * thick], [half * (1 - b) + nx * 0.05, board + rise * b + nz * 0.05])
  }
  const tip = right.pop()!
  const points = [...right, [0, tip[1]], ...right.map(([x, z]) => [-x, z]).reverse()]
  return { base: { kind: 'extrude', points: points.map((p) => p.map(r2)), h: r2(length) }, rotate }
}

function shapes(p: Piece): Built[] {
  const { wide: x, deep: y, tall: z_ } = p
  switch (p.shape) {
    case 'box': {
      const features: unknown[] = []
      // Round every edge when there's height for it, otherwise just the upright ones.
      const chunky = !p.hollow && z_ >= Math.min(x, y) * 0.4
      const round = Math.min(p.round ?? 0, chunky ? Math.min(x, y, z_) * 0.45 : (Math.min(x, y) / 2) * 0.95)
      if (p.lines && Math.min(x, y, z_) >= 6) {
        // Boards: a slightly smaller core with full-size planks around it.
        const size = p.lines === 'across' ? z_ : x
        const count = clamp(Math.round(size / clamp(size / 10, 4, 12)), 2, 24)
        const pitch = size / count
        const gap = clamp(pitch * 0.12, 0.4, 0.8)
        if (p.lines === 'across') {
          return [{ base: box(x - 1, y - 1, z_), features: Array.from({ length: count }, (_, i) => add(box(x, y, pitch - gap), [0, 0, i * pitch + gap / 2])) }]
        }
        const deepCount = clamp(Math.round(y / pitch), 2, 24)
        return [{ base: box(x, y, z_), features: [
          cut(box(gap, 0.6, z_ + 2), [0, -y / 2 + 0.29, -1], { kind: 'grid', nx: count - 1, ny: 1, dx: r2(pitch), dy: 0 }),
          cut(box(gap, 0.6, z_ + 2), [0, y / 2 - 0.29, -1], { kind: 'grid', nx: count - 1, ny: 1, dx: r2(pitch), dy: 0 }),
          cut(box(0.6, gap, z_ + 2), [-x / 2 + 0.29, 0, -1], { kind: 'grid', nx: 1, ny: deepCount - 1, dx: 0, dy: r2(y / deepCount) }),
          cut(box(0.6, gap, z_ + 2), [x / 2 - 0.29, 0, -1], { kind: 'grid', nx: 1, ny: deepCount - 1, dx: 0, dy: r2(y / deepCount) })
        ] }]
      }
      if (round >= 0.3) features.push({ type: 'fillet', radius: r2(round), edges: chunky || (!p.hollow && round <= z_ * 0.45) ? 'all' : 'vertical' })
      if (p.hollow && p.hollow * 2 < Math.min(x, y)) features.push({ type: 'shell', thickness: Math.max(0.8, p.hollow), open: 'top' })
      return [{ base: box(x, y, z_), features }]
    }
    // Round shapes take their diameter from the two sizes that should match.
    case 'cylinder': return [{ base: { kind: 'cylinder', d: Math.min(x, y), h: z_ }, features: p.hollow && p.hollow * 2 < Math.min(x, y) ? [{ type: 'shell', thickness: Math.max(0.8, p.hollow), open: 'top' }] : [] }]
    case 'hexagon': return [{ base: { kind: 'prism', sides: 6, across: Math.min(x, y), h: z_ } }]
    case 'wheel': return [{ base: { kind: 'cylinder', d: Math.min(x, z_), h: y }, rotate: END_ON }]
    case 'bar': return [{ base: { kind: 'cylinder', d: Math.min(y, z_), h: x }, rotate: [0, 90, 0] }]
    case 'cone': return [{ base: { kind: 'cone', d1: Math.min(x, y), d2: r2((Math.min(x, y) * (p.top ?? 0)) / 100), h: z_ } }]
    case 'ball': return [{ base: { kind: 'sphere', d: Math.min(x, y, z_) }, sink: Math.min(x, y, z_) * 0.12 }]
    case 'fin': return [{ base: { kind: 'extrude', points: [[0, 0], [-y, 0], [0, z_]].map((q) => q.map(r2)).reverse(), h: x }, rotate: SIDE_ON }]
    case 'prow': {
      // The curved, pointed end of a hull, seen from above.
      const curve = [[-1, 0], [-0.97, 0.25], [-0.82, 0.55], [-0.5, 0.82], [0, 1]]
      const side = curve.map(([a, b]) => [r2((a * x) / 2), r2(-b * y)])
      return [{ base: { kind: 'extrude', points: [...side, ...side.slice(0, -1).map(([a, b]) => [-a, b]).reverse()], h: z_ } }]
    }
    case 'nose': return [{ base: { kind: 'dome', d: Math.min(x, z_), h: y }, rotate: END_ON }]
    case 'spike': return [{ base: { kind: 'cone', d1: Math.min(x, z_), d2: r2((Math.min(x, z_) * (p.top ?? 0)) / 100), h: y }, rotate: END_ON }]
    case 'dome': return [{ base: { kind: 'dome', d: Math.min(x, y), h: z_ } }]
    case 'pyramid': return [{ base: { kind: 'taper', x, y, z: z_, topX: 0, topY: 0 } }]
    case 'taper': return [{ base: { kind: 'taper', x, y, z: z_, topX: r2((x * (p.top ?? 70)) / 100), topY: r2((y * (p.top ?? 70)) / 100) } }]
    case 'ramp': return [{ base: { kind: 'wedge', x, y, z: z_ } }]
    case 'arch': return [{ base: { kind: 'arch', x, y, z: Math.max(z_, x / 2 + 0.5) } }]
    case 'roof': return [z_ < 6 ? { base: { kind: 'gable', x, y, z: z_, ridge: 'x' } } : shingled(y, x, z_, SIDE_ON)]
    case 'roof_end': return [z_ < 6 ? { base: { kind: 'gable', x, y, z: z_, ridge: 'y' } } : shingled(x, y, z_, END_ON)]
    case 'window': {
      const deep = clamp(y, 1, 4)
      const frame = clamp(Math.min(x, z_) * 0.12, 0.8, 4)
      if (Math.min(x, z_) < 5) return [{ base: box(x, deep, z_), color: p.color2 ?? 'light_blue' }]
      const bar = frame * 0.6
      const front = -deep / 2
      const features = [cut(box(x - 2 * frame, deep + 2, z_ - 2 * frame), [0, 0, frame])]
      if (x > 7) features.push(add(box(bar, deep * 0.8, z_ - frame), [0, deep * 0.1, frame / 2]))
      if (z_ > 9) features.push(add(box(x - frame, deep * 0.8, bar), [0, deep * 0.1, z_ / 2 - bar / 2]))
      features.push(add(box(x, deep + frame * 0.8, frame), [0, front + deep / 2 - frame * 0.4, 0]))
      return [
        { base: box(x, deep, z_), features },
        { suffix: 'glass', base: box(x - 0.4, deep * 0.45, z_ - 0.4), color: p.color2 ?? 'light_blue' }
      ]
    }
    case 'door': {
      const deep = clamp(y, 1, 4)
      const frame = clamp(x * 0.1, 0.8, 4)
      const [w, h] = [x - 2 * frame, z_ - frame]
      const panel = (up: number, tall: number) => add(box(w * 0.62, deep * 0.7, tall), [0, -deep * 0.1, up])
      return [
        { base: box(x, deep, z_), features: [cut(box(w, deep + 2, h + 1), [0, 0, -1])], color: p.color2 ?? 'white' },
        { suffix: 'leaf', base: box(x - 0.4, deep * 0.5, z_ - 0.3), features: w > 5 ? [panel(h * 0.1, h * 0.34), panel(h * 0.54, h * 0.36)] : [], color: p.color },
        ...(w > 5 ? [{ suffix: 'knob', base: { kind: 'sphere', d: r2(clamp(x * 0.1, 1, 4)) }, on: `${p.id}_leaf`, sides: ['front'], at: [[84, 48] as [number, number]], sink: 0.2, color: 'yellow' as const }] : [])
      ]
    }
    case 'tire': {
      const d = Math.min(x, z_)
      const rim = d * 0.6
      return [
        { base: { kind: 'cylinder', d, h: y }, features: [{ type: 'fillet', radius: r2(Math.min(y * 0.22, d * 0.08)), edges: 'all' }], rotate: END_ON },
        { suffix: 'rim', base: { kind: 'cylinder', d: r2(rim), h: r2(Math.max(0.8, y * 0.12)) }, rotate: END_ON, on: p.id, sides: ['front'], at: [[50, 50]], color: p.color2 ?? 'gray',
          features: d < 9 ? [] : [cut({ kind: 'cylinder', d: r2(rim * 0.2), h: 50 }, [0, 0, -1], { kind: 'circular', count: 5, circleD: r2(rim * 0.62) })] },
        { suffix: 'hub', base: { kind: 'dome', d: r2(rim * 0.32), h: r2(Math.max(0.6, rim * 0.1)) }, rotate: END_ON, on: `${p.id}_rim`, sides: ['front'], at: [[50, 50]], color: p.color2 ?? 'gray' }
      ]
    }
    case 'stairs': {
      const steps = clamp(Math.round(z_ / clamp(z_ / 4, 2, 5)), 2, 20)
      const points: number[][] = [[-y / 2, 0], [y / 2, 0], [y / 2, z_]]
      for (let i = steps - 1; i >= 0; i--) {
        const front = -y / 2 + (y * i) / steps
        points.push([front, (z_ * (i + 1)) / steps])
        if (i) points.push([front, (z_ * i) / steps])
      }
      return [{ base: { kind: 'extrude', points: points.map((q) => q.map(r2)), h: x }, rotate: SIDE_ON }]
    }
    case 'column': {
      const r = Math.min(x, y) / 2
      const foot = clamp(z_ * 0.07, 0.8, r * 1.2)
      const points = [[0, 0], [r, 0], [r, foot], [r * 0.74, foot * 1.5], [r * 0.64, z_ - foot * 1.6], [r, z_ - foot], [r, z_], [0, z_]]
      return [{ base: { kind: 'revolve', points: points.map((q) => q.map(r2)) } }]
    }
    case 'fence': {
      const post = clamp(y, 0.8, 4)
      const count = clamp(Math.round(x / clamp(z_ * 0.35, 3, 15)) + 1, 2, 40)
      return [{ base: box(x, post * 0.7, post), features: [
        add(box(x, post * 0.7, post * 0.8), [0, 0, z_ * 0.78]),
        add(box(post, post, z_), [0, 0, 0], { kind: 'grid', nx: count, ny: 1, dx: r2((x - post) / (count - 1)), dy: 0 })
      ] }]
    }
    case 'battlements': {
      const wall = clamp(Math.min(x, y) * 0.12, 1.2, 5)
      const low = z_ * 0.45
      if (p.round) {
        const d = Math.min(x, y)
        const count = clamp(Math.round((Math.PI * d) / clamp(d * 0.3, 5, 16)), 5, 16)
        return [{ base: { kind: 'cylinder', d, h: z_ }, features: [
          cut({ kind: 'cylinder', d: r2(d - 2 * wall), h: z_ }, [0, 0, Math.min(1, low / 2)]),
          cut(box(wall * 3, (Math.PI * d) / count / 2.2, z_), [0, 0, low], { kind: 'circular', count, circleD: r2(d - wall) })
        ] }]
      }
      const slots = (length: number) => clamp(Math.round(length / clamp(Math.min(x, y) * 0.4, 6, 16)), 1, 20)
      const [nx, ny] = [slots(x), slots(y)]
      return [{ base: box(x, y, z_), features: [
        cut(box(x - 2 * wall, y - 2 * wall, z_), [0, 0, Math.min(1, low / 2)]),
        cut(box(x / nx / 2.1, y + 2, z_), [0, 0, low], { kind: 'grid', nx, ny: 1, dx: r2(x / nx), dy: 0 }),
        cut(box(x + 2, y / ny / 2.1, z_), [0, 0, low], { kind: 'grid', nx: 1, ny, dx: 0, dy: r2(y / ny) })
      ] }]
    }
  }
}

/** Every part made from a piece, the main one first. "all" is the design so far, to look up what it's attached to. */
export function toParts(piece: Piece, all: Piece[]): Part[] {
  let { on, sides, at } = piece
  let sink = piece.sink ?? 0
  // "The door is on the doorway" where the doorway is a cut-out: put it at the back of the recess.
  for (let host = all.find((q) => q.id === on), n = 0; host?.cut && n < 5; host = all.find((q) => q.id === on), n++) {
    ;({ on, sides, at } = host)
    sink += host.deep
  }
  const ground = on === 'ground'
  return shapes(piece).map((b): Part => partSchema.parse({
    id: b.suffix ? `${piece.id}_${b.suffix}` : piece.id,
    name: title(b.suffix ? `${piece.id}_${b.suffix}` : piece.id),
    base: b.base, features: b.features ?? [], rotate: b.rotate ?? [0, 0, 0],
    color: COLORS[b.color ?? piece.color],
    cut: Boolean(piece.cut && !ground),
    placement: b.on
      ? { mode: 'face', target: b.on, sides: b.sides, at: b.at, sink: b.sink ?? 0 }
      : ground
        ? { mode: 'at', ...groundPositions(piece, at) }
        : { mode: 'face', target: on, sides, at, sink: r2(sink + (piece.sink === undefined ? (b.sink ?? 0) : 0)) }
  })).slice(0, piece.cut ? 1 : undefined)
}

/** On the ground, "at" is millimetres from the middle. Shapes modelled lying over need lifting and centring. */
function groundPositions(p: Piece, at: Piece['at']) {
  const places = at.map(([a, b]) => (a === 50 && b === 50 ? [0, 0] : [a, b]))
  const [dx, dy, dz] =
    ['wheel', 'tire', 'nose', 'spike'].includes(p.shape) ? [0, p.deep / 2, Math.min(p.wide, p.tall) / 2]
    : p.shape === 'bar' ? [-p.wide / 2, 0, Math.min(p.deep, p.tall) / 2]
    : p.shape === 'roof' || p.shape === 'stairs' ? [-p.wide / 2, 0, 0]
    : p.shape === 'roof_end' ? [0, p.deep / 2, 0]
    : [0, 0, 0]
  const [position, ...also] = places.map(([x, y]) => [x + dx, y + dy, dz + Math.max(0, -(p.sink ?? 0))])
  return { position, ...(also.length ? { also } : {}) }
}
