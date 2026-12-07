import { z } from 'zod'
import { pieceSchema, type Piece } from './pieces'

const mm = z.number().min(0.4).max(3000).optional()
/**
 * Resizing what's there is something a small model does reliably. Rebuilding it isn't.
 * Sizes are in mm: asked for percentages, it writes millimetres anyway.
 */
export const changeSchema = z.object({
  id: z.string(),
  wide: mm, deep: mm, tall: mm,
  color: pieceSchema.shape.color.optional(),
  color2: pieceSchema.shape.color2
})
export type Change = z.output<typeof changeSchema>

export interface Edit { change: Change[]; remove: string[]; add: Piece[] }

/** Round shapes keep their two equal sizes equal, whichever one was mentioned. */
const PAIRS: Partial<Record<Piece['shape'], ['wide' | 'deep', 'deep' | 'tall']>> = {
  cylinder: ['wide', 'deep'], cone: ['wide', 'deep'], dome: ['wide', 'deep'], column: ['wide', 'deep'], hexagon: ['wide', 'deep'],
  wheel: ['wide', 'tall'], tire: ['wide', 'tall'], nose: ['wide', 'tall'], spike: ['wide', 'tall'], bar: ['deep', 'tall']
}

export function applyChange(design: Piece[], edit: Edit): Piece[] {
  const removed = new Set(edit.remove)
  // Taking away something the rest hangs on would lose it all, so such pieces stay unless replaced.
  const added = new Set(edit.add.map((p) => p.id))
  const out = design.filter((p) => !removed.has(p.id) || added.has(p.id)).map((p) => {
    const c = edit.change.find((x) => x.id === p.id)
    if (!c) return p
    const size = { wide: c.wide ?? p.wide, deep: c.deep ?? p.deep, tall: c.tall ?? p.tall }
    const pair = PAIRS[p.shape]
    if (pair) {
      const given = pair.map((k) => c[k]).filter((v) => v !== undefined)
      if (given.length) for (const k of pair) size[k] = Math.max(...given)
    }
    if (p.shape === 'ball') size.wide = size.deep = size.tall = c.wide ?? c.tall ?? c.deep ?? p.wide
    return { ...p, ...size, color: c.color ?? p.color, ...(c.color2 ?? p.color2 ? { color2: c.color2 ?? p.color2 } : {}) }
  })
  for (const p of edit.add) {
    const i = out.findIndex((q) => q.id === p.id)
    if (i >= 0) out[i] = p
    else out.push(p)
  }
  // What was attached to a removed piece moves to whatever that piece was attached to.
  const hostOf = new Map(design.map((p) => [p.id, p]))
  const ids = new Set(out.map((p) => p.id))
  return inOrder(out.flatMap((p) => {
    let { on } = p
    if (on === 'ground' || ids.has(on)) return [p]
    const lost = hostOf.get(on)
    // Details of a removed piece (a knob, glass) go with it; things standing on it step down.
    if (!lost || p.sides.some((s) => s !== 'top')) return []
    for (let h: Piece | undefined = lost; h && !ids.has(on); h = hostOf.get(h.on)) on = h.on
    return on === 'ground' ? [{ ...p, on, at: [[0, 0]] as [number, number][] }] : ids.has(on) ? [{ ...p, on }] : []
  }))
}

/** Hosts before what's on them. Anything left over hangs on nothing, or on itself, and is dropped. */
function inOrder(pieces: Piece[]): Piece[] {
  const out: Piece[] = []
  const done = new Set(['ground'])
  let waiting = pieces
  while (waiting.length) {
    const ready = waiting.filter((p) => done.has(p.on))
    if (!ready.length) break
    for (const p of ready) { out.push(p); done.add(p.id) }
    waiting = waiting.filter((p) => !done.has(p.id))
  }
  return out
}
