import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import initOC from 'replicad-opencascadejs'
import {
  draw, drawPolysides, drawRectangle, exportSTEP, getOC, makeBaseBox, makeCompound, makeCylinder, makeSphere, measureVolume, setOC,
  type Shape3D, type Sketch
} from 'replicad'
import type { CadDocument, Face, Feature, Part, Shape, Vec3 } from '../../shared/schema'
import type { Bounds, BuiltPart, ExportFormat } from '../../shared/types'
import { clean } from '../../shared/units'
import { weldMesh, write3mf, type NamedMesh } from './threemf'

let ready: Promise<void> | null = null
export function initKernel(): Promise<void> {
  ready ??= (async () => {
    const wasmPath = createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')
    const init = initOC as unknown as (options: { wasmBinary: Uint8Array }) => Promise<Parameters<typeof setOC>[0]>
    setOC(await init({ wasmBinary: readFileSync(wasmPath) }))
  })()
  return ready
}

/** A modelling problem worth explaining to the user or the AI. */
export class BuildError extends Error {}

const AXIS: Record<Face, { axis: 0 | 1 | 2; dir: 1 | -1 }> = {
  right: { axis: 0, dir: 1 }, left: { axis: 0, dir: -1 },
  back: { axis: 1, dir: 1 }, front: { axis: 1, dir: -1 },
  top: { axis: 2, dir: 1 }, bottom: { axis: 2, dir: -1 }
}
const NORMAL_PLANE = ['YZ', 'XZ', 'XY'] as const
const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const O: Vec3 = [0, 0, 0]

// replicad transforms consume their receiver, so always transform a clone.
const move = (s: Shape3D, v: Vec3): Shape3D => s.clone().translate(v)
function turn(s: Shape3D, [rx, ry, rz]: Vec3): Shape3D {
  let out = s.clone()
  if (rx) out = out.rotate(rx, O, X)
  if (ry) out = out.rotate(ry, O, Y)
  if (rz) out = out.rotate(rz, O, Z)
  return out
}

function boundsOf(s: Shape3D): Bounds {
  const [min, max] = s.boundingBox.bounds
  return { min: min.map(clean) as Vec3, max: max.map(clean) as Vec3 }
}
const center = (b: Bounds): Vec3 => b.min.map((v, i) => (v + b.max[i]) / 2) as Vec3

/**
 * OpenCascade can return broken geometry without raising anything (for example an
 * 8 mm fillet on a 10 mm cube), so every result is checked before it's used.
 */
function check(s: Shape3D): number {
  const volume = measureVolume(s)
  const { min, max } = boundsOf(s)
  const box = max.reduce((acc, v, i) => acc * (v - min[i]), 1)
  if (!Number.isFinite(volume) || volume <= 1e-6) throw new BuildError('it leaves no solid material')
  if (volume > box * (1 + 1e-6)) throw new BuildError('it produces invalid geometry')
  const OC = getOC()
  const analyzer = new OC.BRepCheck_Analyzer(s.wrapped, true, false, false)
  const valid = analyzer.IsValid()
  analyzer.delete()
  if (!valid) throw new BuildError('it produces invalid geometry')
  return volume
}

function polygon(points: [number, number][]) {
  const clean = points.filter((p, i) => {
    const q = points[(i + 1) % points.length]
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6
  })
  const area = clean.reduce((sum, [x, y], i) => {
    const [x2, y2] = clean[(i + 1) % clean.length]
    return sum + x * y2 - x2 * y
  }, 0)
  if (clean.length < 3 || Math.abs(area) < 1e-6) throw new BuildError('the outline has no area')
  if (selfIntersects(clean)) throw new BuildError('the outline crosses itself')
  const pen = draw(clean[0])
  for (const p of clean.slice(1)) pen.lineTo(p)
  return pen.close()
}

function selfIntersects(p: [number, number][]): boolean {
  const side = (a: number[], b: number[], c: number[]) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % p.length]]
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true
    }
  }
  return false
}

function revolve(points: [number, number][]): Shape3D {
  return polygon(points).sketchOnPlane('XZ').revolve() as Shape3D
}

/** An outline seen from the front (x, z), extruded front to back and centred, then turned about Z. */
function standing(outline: [number, number][], length: number, turnZ: number): Shape3D {
  const solid = move(turn(polygon(outline).sketchOnPlane('XY').extrude(length) as Shape3D, [90, 0, 0]), [0, length / 2, 0])
  return turnZ ? turn(solid, [0, 0, turnZ]) : solid
}

/** Primitives sit on z = 0, centred on X and Y (outlines keep their own coordinates). */
function makeShape(shape: Shape): Shape3D {
  switch (shape.kind) {
    case 'box': return makeBaseBox(shape.x, shape.y, shape.z)
    case 'cylinder': return makeCylinder(shape.d / 2, shape.h)
    case 'sphere': return makeSphere(shape.d / 2).translateZ(shape.d / 2)
    case 'cone':
      if (shape.d1 === shape.d2) {
        if (!shape.d1) throw new BuildError('both cone diameters are 0')
        return makeCylinder(shape.d1 / 2, shape.h)
      }
      return revolve([[0, 0], [shape.d1 / 2, 0], [shape.d2 / 2, shape.h], [0, shape.h]])
    case 'prism': {
      const circumradius = shape.across / 2 / Math.cos(Math.PI / shape.sides)
      return drawPolysides(circumradius, shape.sides).sketchOnPlane('XY').extrude(shape.h) as Shape3D
    }
    case 'angle':
    case 'channel': {
      const { x, y, z, t } = shape
      if (t >= z || t * (shape.kind === 'channel' ? 2 : 1) >= x) throw new BuildError('the walls are too thick for its size')
      const [l, r] = [-x / 2, x / 2]
      const outline: [number, number][] = shape.kind === 'angle'
        ? [[l, 0], [r, 0], [r, t], [l + t, t], [l + t, z], [l, z]]
        : [[l, 0], [r, 0], [r, z], [r - t, z], [r - t, t], [l + t, t], [l + t, z], [l, z]]
      // Drawn flat, then stood up so the outline faces front and the length runs along Y.
      const bar = polygon(outline).sketchOnPlane('XY').extrude(y) as Shape3D
      return move(turn(bar, [90, 0, 0]), [0, y / 2, 0])
    }
    case 'gable': {
      const [across, along] = shape.ridge === 'x' ? [shape.y, shape.x] : [shape.x, shape.y]
      return standing([[-across / 2, 0], [across / 2, 0], [0, shape.z]], along, shape.ridge === 'x' ? 90 : 0)
    }
    case 'wedge': return standing([[-shape.y / 2, 0], [shape.y / 2, 0], [shape.y / 2, shape.z]], shape.x, 90)
    case 'arch': {
      const r = shape.x / 2
      if (shape.z <= r) throw new BuildError('an arch must be taller than half its width')
      const outline = draw([-r, 0]).lineTo([r, 0]).lineTo([r, shape.z - r]).threePointsArcTo([-r, shape.z - r], [0, shape.z]).close()
      return move(turn(outline.sketchOnPlane('XY').extrude(shape.y) as Shape3D, [90, 0, 0]), [0, shape.y / 2, 0])
    }
    case 'taper': {
      if (shape.topX === shape.x && shape.topY === shape.y) return makeBaseBox(shape.x, shape.y, shape.z)
      // A zero-width top is a ridge or a point; lofting needs a sliver.
      const top = drawRectangle(Math.max(shape.topX, 0.02), Math.max(shape.topY, 0.02)).sketchOnPlane('XY', shape.z) as Sketch
      return (drawRectangle(shape.x, shape.y).sketchOnPlane('XY') as Sketch).loftWith(top, { ruled: true }) as Shape3D
    }
    case 'dome': {
      const r = shape.d / 2
      const { h } = shape
      if (h > r + 1e-9) {
        // Taller than a half ball: a straight wall with a half ball on top.
        const mid: [number, number] = [r * Math.SQRT1_2, h - r + r * Math.SQRT1_2]
        return draw([0, 0]).lineTo([r, 0]).lineTo([r, h - r]).threePointsArcTo([0, h], mid).close().sketchOnPlane('XZ').revolve() as Shape3D
      }
      const ball = (r * r + h * h) / (2 * h)
      const half = Math.atan2(r, ball - h) / 2
      const mid: [number, number] = [ball * Math.sin(half), h - ball + ball * Math.cos(half)]
      return draw([0, 0]).lineTo([r, 0]).threePointsArcTo([0, h], mid).close().sketchOnPlane('XZ').revolve() as Shape3D
    }
    case 'extrude': return polygon(shape.points).sketchOnPlane('XY').extrude(shape.h) as Shape3D
    case 'revolve': return revolve(shape.points)
  }
}

type Repeat = Extract<Feature, { type: 'hole' }>['repeat']

function copies(tool: Shape3D, repeat: Repeat, u: Vec3 = X, v: Vec3 = Y): Shape3D[] {
  if (!repeat) return [tool]
  if (repeat.kind === 'circular') {
    const first = move(tool, [repeat.circleD / 2, 0, 0])
    const { min, max } = boundsOf(first)
    if (Math.abs(min[0] + max[0]) < 1e-6 && Math.abs(min[1] + max[1]) < 1e-6) {
      throw new BuildError('the circular copies all land on the centre; give "repeat" a circleD')
    }
    return Array.from({ length: repeat.count }, (_, i) => turn(first, [0, 0, (360 * i) / repeat.count]))
  }
  if (repeat.nx > 1 && !repeat.dx) throw new BuildError('the grid has nx above 1 but dx is 0, so its copies overlap; nx goes with dx and ny with dy')
  if (repeat.ny > 1 && !repeat.dy) throw new BuildError('the grid has ny above 1 but dy is 0, so its copies overlap; nx goes with dx and ny with dy')
  const out: Shape3D[] = []
  for (let i = 0; i < repeat.nx; i++) {
    for (let j = 0; j < repeat.ny; j++) {
      const a = (i - (repeat.nx - 1) / 2) * repeat.dx
      const b = (j - (repeat.ny - 1) / 2) * repeat.dy
      out.push(move(tool, [0, 1, 2].map((k) => u[k] * a + v[k] * b) as Vec3))
    }
  }
  return out
}

function subtract(solid: Shape3D, tools: Shape3D[], what: string): Shape3D {
  let volume = measureVolume(solid)
  for (const [i, tool] of tools.entries()) {
    solid = solid.cut(tool)
    const next = measureVolume(solid)
    if (next <= 1e-6) throw new BuildError('it leaves no solid material')
    if (volume - next < 1e-5) {
      const which = tools.length > 1 ? ` (copy ${i + 1} of ${tools.length})` : ''
      throw new BuildError(`the ${what}${which} removes nothing; it misses the material`)
    }
    volume = next
  }
  return solid
}

function drill(solid: Shape3D, f: Extract<Feature, { type: 'hole' }>): Shape3D {
  const b = boundsOf(solid)
  const { axis, dir } = AXIS[f.face]
  const [u, v] = axis === 2 ? [X, Y] : axis === 1 ? [X, Z] : [Y, Z]
  const mid = center(b)
  const surface = [0, 1, 2].map((k) =>
    k === axis ? (dir > 0 ? b.max[k] : b.min[k]) : mid[k] + u[k] * f.u + v[k] * f.v
  ) as Vec3
  const inward = O.map((_, k) => (k === axis ? -dir : 0)) as Vec3
  const extent = b.max[axis] - b.min[axis]
  // Tools start slightly outside the part so they never share a face with it.
  const over = 1
  const start = surface.map((s, k) => s - inward[k] * over) as Vec3
  const cylinder = (d: number, depth: number) => makeCylinder(d / 2, depth + over, start, inward)

  if (f.counterbore && f.counterbore.d <= f.d) throw new BuildError('the counterbore must be wider than the hole')
  if (f.countersink && f.countersink.d <= f.d) throw new BuildError('the countersink must be wider than the hole')

  const across = [0, 1, 2].filter((k) => k !== axis)
  const grid = f.repeat?.kind === 'grid' ? f.repeat : null
  const spread = grid ? [((grid.nx - 1) / 2) * Math.abs(grid.dx), ((grid.ny - 1) / 2) * Math.abs(grid.dy)] : [0, 0]
  const breaksOut = across.some((k, i) => Math.abs(surface[k] - mid[k]) + spread[i] + f.d / 2 > (b.max[k] - b.min[k]) / 2 + 1e-6)
  if (breaksOut) {
    const room = across.map((k) => clean((b.max[k] - b.min[k]) / 2 - f.d / 2))
    throw new BuildError(`the hole breaks out of the edge; its centre must stay within ${room[0]} mm (u) and ${room[1]} mm (v) of the middle of the face. For an open notch use a cut`)
  }

  // Spacing smaller than the hole makes copies that run into each other: never what was meant.
  if (grid && ((grid.nx > 1 && Math.abs(grid.dx) < f.d) || (grid.ny > 1 && Math.abs(grid.dy) < f.d))) {
    throw new BuildError(`the copies are closer together than the hole is wide, so they overlap (nx ${grid.nx} with dx ${grid.dx}, ny ${grid.ny} with dy ${grid.dy}). nx copies are spaced dx apart along u, ny copies dy apart along v`)
  }
  const depth = f.depth === 'through' ? extent + over : f.depth
  solid = subtract(solid, copies(cylinder(f.d, depth), f.repeat, u, v), 'hole')
  if (f.counterbore) {
    solid = subtract(solid, copies(cylinder(f.counterbore.d, f.counterbore.depth), f.repeat, u, v), 'counterbore')
  }
  if (f.countersink) {
    // 90 degrees: the radius shrinks 1 mm per mm of depth. Built pointing down from z = 0, then aimed.
    const r = f.countersink.d / 2
    const cone = revolve([[0, over], [r + over, over], [0, -r]])
    const aim: Record<Face, Vec3> = {
      top: O, bottom: [180, 0, 0], front: [90, 0, 0], back: [-90, 0, 0], right: [0, 90, 0], left: [0, -90, 0]
    }
    solid = subtract(solid, copies(move(turn(cone, aim[f.face]), surface), f.repeat, u, v), 'countersink')
  }
  return solid
}

function applyFeature(solid: Shape3D, f: Feature): Shape3D {
  const b = boundsOf(solid)
  switch (f.type) {
    case 'add': {
      const before = measureVolume(solid)
      for (const s of copies(move(turn(makeShape(f.shape), f.rotate), f.at), f.repeat)) solid = solid.fuse(s)
      if (measureVolume(solid) - before < 1e-5) throw new BuildError('it adds nothing; it is entirely inside the part')
      return solid
    }
    case 'cut':
      return subtract(solid, copies(move(turn(makeShape(f.shape), f.rotate), f.at), f.repeat), 'cut')
    case 'hole':
      return drill(solid, f)
    case 'fillet':
    case 'chamfer': {
      const edges = f.edges
      const amount = f.type === 'fillet' ? f.radius : f.size
      const finder =
        edges === 'all' ? undefined
        : edges === 'vertical' ? (e: any) => e.inDirection('Z')
        : (e: any) => e.inPlane('XY', edges === 'top' ? b.max[2] : b.min[2])
      const out = f.type === 'fillet' ? solid.fillet(amount, finder) : solid.chamfer(amount, finder)
      const after = boundsOf(out)
      if (after.min.some((v, i) => v < b.min[i] - 1e-3) || after.max.some((v, i) => v > b.max[i] + 1e-3)) {
        throw new BuildError('it produces invalid geometry')
      }
      if (Math.abs(measureVolume(out) - measureVolume(solid)) < 1e-9) throw new BuildError('no edges were changed')
      return out
    }
    case 'shell': {
      const { axis, dir } = AXIS[f.open]
      const origin = O.map((_, k) => (k === axis ? (dir > 0 ? b.max[k] : b.min[k]) : 0)) as Vec3
      const out = solid.shell(f.thickness, (x) => x.inPlane(NORMAL_PLANE[axis], origin))
      if (measureVolume(out) >= measureVolume(solid) - 1e-5) throw new BuildError('the walls are too thick to leave a cavity')
      return out
    }
  }
}

const HINT: Partial<Record<Feature['type'], string>> = {
  fillet: 'The radius is probably too large for the edges it touches, or there are no such edges.',
  chamfer: 'The size is probably too large for the edges it touches, or there are no such edges.',
  shell: 'The wall is probably too thick, or there is no flat face on the open side.'
}

function attempt<T>(label: string, hint: string | undefined, fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    // Kernel exceptions are opaque, so only BuildError text is worth passing on.
    const reason = e instanceof BuildError ? e.message : 'the geometry kernel could not compute it'
    throw new BuildError(`${label} failed: ${reason}.${hint ? ' ' + hint : ''}`)
  }
}

function makePart(part: Part): Shape3D {
  let solid = attempt(`${part.name}: base ${part.base.kind}`, undefined, () => {
    const s = makeShape(part.base)
    check(s)
    return s
  })
  part.features.forEach((f, i) => {
    solid = attempt(`${part.name}: feature ${i + 1} (${f.type})`, HINT[f.type], () => {
      const next = applyFeature(solid, f)
      check(next)
      return next
    })
  })
  return turn(solid, part.rotate)
}

/** Order parts so each comes after the part it's placed against. */
function placementOrder(parts: Part[]): Part[] {
  const byId = new Map<string, Part>()
  for (const p of parts) {
    if (byId.has(p.id)) throw new BuildError(`Two parts share the id "${p.id}".`)
    byId.set(p.id, p)
  }
  const done = new Set<string>()
  const visiting = new Set<string>()
  const out: Part[] = []
  const visit = (p: Part) => {
    if (done.has(p.id)) return
    if (visiting.has(p.id)) throw new BuildError(`${p.name} is placed against itself through a loop of parts.`)
    visiting.add(p.id)
    if (p.cut && p.placement.mode !== 'face') throw new BuildError(`${p.name} is a cut, so it must be attached to a side of another part.`)
    if (p.placement.mode !== 'at') {
      const target = byId.get(p.placement.target)
      if (!target) throw new BuildError(`${p.name} is placed against "${p.placement.target}", which doesn't exist.`)
      if (target.cut) throw new BuildError(`${p.name} is attached to "${target.id}", which is a cut-out.`)
      visit(target)
    }
    done.add(p.id)
    out.push(p)
  }
  parts.forEach(visit)
  return out
}

/** One copy of a part: turned about Z, then moved. */
interface Instance { turn: 0 | 90 | 180 | 270; move: Vec3; bounds: Bounds }
interface Mesh { vertices: number[]; triangles: number[] }

function turnPoint([x, y, z]: Vec3, turn: Instance['turn']): Vec3 {
  return turn === 90 ? [-y, x, z] : turn === 180 ? [-x, -y, z] : turn === 270 ? [y, -x, z] : [x, y, z]
}
function turnBounds(b: Bounds, turn: Instance['turn']): Bounds {
  const [p, q] = [turnPoint(b.min, turn), turnPoint(b.max, turn)]
  return { min: p.map((v, i) => Math.min(v, q[i])) as Vec3, max: p.map((v, i) => Math.max(v, q[i])) as Vec3 }
}
const shiftBounds = (b: Bounds, v: Vec3): Bounds =>
  ({ min: b.min.map((n, i) => clean(n + v[i])) as Vec3, max: b.max.map((n, i) => clean(n + v[i])) as Vec3 })

const FACING: Record<Face, Instance['turn']> = { front: 0, right: 90, back: 180, left: 270, top: 0, bottom: 0 }

/**
 * How far the surface lies behind the bounding box where a piece will sit, so a chimney
 * reaches a sloped roof and a button reaches a round body.
 */
function settle(target: Mesh, at: Instance, piece: Bounds, axis: 0 | 1 | 2, dir: 1 | -1): number {
  const others = [0, 1, 2].filter((k) => k !== axis)
  const N = 5
  const best = new Float64Array(N * N).fill(-Infinity)
  const point = (i: number): Vec3 => turnPoint(target.vertices.slice(i * 3, i * 3 + 3) as Vec3, at.turn).map((v, k) => v + at.move[k]) as Vec3
  const spot = (n: number, k: number) => piece.min[k] + (piece.max[k] - piece.min[k]) * (0.02 + (0.96 * n) / (N - 1))
  for (let t = 0; t < target.triangles.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => point(target.triangles[t + i]))
    const [u, v] = others
    const area = (b[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (b[v] - a[v])
    if (Math.abs(area) < 1e-9) continue
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const [x, y] = [spot(i, u), spot(j, v)]
      const wb = ((x - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (y - a[v])) / area
      const wc = ((b[u] - a[u]) * (y - a[v]) - (x - a[u]) * (b[v] - a[v])) / area
      if (wb < -1e-6 || wc < -1e-6 || wb + wc > 1 + 1e-6) continue
      const depth = dir * (a[axis] + wb * (b[axis] - a[axis]) + wc * (c[axis] - a[axis]))
      best[i * N + j] = Math.max(best[i * N + j], depth)
    }
  }
  const face = dir * (dir > 0 ? at.bounds.max[axis] : at.bounds.min[axis])
  const gaps = [...best].filter(Number.isFinite).map((d) => Math.max(0, face - d))
  if (!gaps.length) return 0
  // Reach the lowest point, but never swallow a thin piece wrapped across a curve.
  return Math.min(Math.max(...gaps), Math.min(...gaps) + 0.6 * (piece.max[axis] - piece.min[axis]))
}

/**
 * Works in the target's own frame and then carries the result to each copy of it, so the
 * "front" of a wheel faces outwards on both flanks of a car.
 */
function attach(part: Part, own: Bounds, target: { own: Bounds; copies: Instance[] }, targetMesh: () => Mesh): Instance[] {
  const p = part.placement as Extract<Part['placement'], { mode: 'face' }>
  const home: Instance = { turn: 0, move: O, bounds: target.own }
  const local: { turn: Instance['turn']; move: Vec3; bounds: Bounds }[] = []
  for (const side of p.sides) for (const [across, up] of p.at) {
    const { axis, dir } = AXIS[side]
    const turn = FACING[side]
    const turned = turnBounds(own, turn)
    // Percent of the free travel, so 0 and 100 are flush and nothing hangs off an edge.
    const along = (k: number, percent: number) => {
      const room = target.own.max[k] - target.own.min[k] - (turned.max[k] - turned.min[k])
      return target.own.min[k] - turned.min[k] + (room * percent) / 100
    }
    const flipped = side === 'back' || side === 'left' ? 100 - across : across
    const moved: Vec3 = [0, 0, 0]
    moved[axis] = dir > 0 ? target.own.max[axis] - turned.min[axis] : target.own.min[axis] - turned.max[axis]
    const [first, second] = [0, 1, 2].filter((k) => k !== axis)
    moved[first] = along(first, flipped)
    moved[second] = along(second, up)
    const depth = turned.max[axis] - turned.min[axis]
    const settled = settle(targetMesh(), home, shiftBounds(turned, moved), axis, dir) + p.sink
    // A cut goes all the way in, standing a hair proud so it never shares a face with its target. On a
    // curve or a slope that can start below the outermost point, so repeat it outwards until it's clear.
    const sinks = part.cut ? [depth - 0.01 + settled] : [settled]
    while (part.cut && sinks.at(-1)! > depth - 0.01 + 1e-6 && sinks.length < 50) sinks.push(Math.max(depth - 0.01, sinks.at(-1)! - depth * 0.8))
    for (const sink of sinks) {
      const move = moved.map((v, k) => (k === axis ? v - dir * sink : v)) as Vec3
      local.push({ turn, move, bounds: shiftBounds(turned, move) })
    }
  }
  if (local.length * target.copies.length > 400) throw new BuildError(`${part.name} would be repeated more than 400 times.`)
  return target.copies.flatMap((copy) => local.map((l): Instance => ({
    turn: ((l.turn + copy.turn) % 360) as Instance['turn'],
    move: turnPoint(l.move, copy.turn).map((v, k) => clean(v + copy.move[k])) as Vec3,
    bounds: shiftBounds(turnBounds(l.bounds, copy.turn), copy.move)
  })))
}

function resolveOrigin(part: Part, own: Bounds, boundsById: Map<string, Bounds>): Vec3 {
  const p = part.placement as Exclude<Part['placement'], { mode: 'face' }>
  if (p.mode === 'at') return p.position
  const target = boundsById.get(p.target)!
  const { axis, dir } = AXIS[p.side]
  const aligns = [p.alignX, p.alignY, p.alignZ]
  return [0, 1, 2].map((k) => {
    let t: number
    if (k === axis) t = dir > 0 ? target.max[k] - own.min[k] : target.min[k] - own.max[k]
    else if (aligns[k] === 'min') t = target.min[k] - own.min[k]
    else if (aligns[k] === 'max') t = target.max[k] - own.max[k]
    else t = center(target)[k] - center(own)[k]
    return clean(t + p.offset[k])
  }) as Vec3
}

/** solids are the separate copies; compound is all of them together. */
interface Placed { key: string; solids: Shape3D[]; compound: Shape3D; built: BuiltPart }
let shapeCache = new Map<string, Shape3D>()
let placedCache = new Map<string, Placed>()

const quality = (b: Bounds) => {
  const diagonal = Math.hypot(...b.max.map((v, i) => v - b.min[i]))
  return { tolerance: Math.min(0.1, Math.max(0.005, diagonal / 2000)), angularTolerance: 0.2 }
}
const union = (all: Bounds[]): Bounds => ({
  min: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k]))) as Vec3,
  max: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k]))) as Vec3
})
const place = (local: Shape3D, i: Instance): Shape3D => move(i.turn ? turn(local, [0, 0, i.turn]) : local, i.move)

function buildPlaced(doc: CadDocument): (Placed | null)[] {
  const shapes = new Map<string, Shape3D>()
  const bounds = new Map<string, Bounds>()
  const instances = new Map<string, Instance[]>()
  const meshes = new Map<string, Mesh>()
  const order = placementOrder(doc.parts)
  const shapeKeyOf = (part: Part) => JSON.stringify([part.base, part.features, part.rotate])

  // First decide where every copy goes, from the parts as they are before any cut-outs.
  for (const part of order) {
    const shapeKey = shapeKeyOf(part)
    const local = shapes.get(shapeKey) ?? shapeCache.get(shapeKey) ?? makePart(part)
    shapes.set(shapeKey, local)
    const own = boundsOf(local)
    let list: Instance[]
    if (part.placement.mode === 'face') {
      const { target } = part.placement
      const host = shapes.get(shapeKeyOf(doc.parts.find((p) => p.id === target)!))!
      list = attach(part, own, { own: boundsOf(host), copies: instances.get(target)! }, () => {
        const mesh = meshes.get(target) ?? host.mesh({ tolerance: 0.2, angularTolerance: 0.4 })
        meshes.set(target, mesh)
        return mesh
      })
    } else {
      const origin = resolveOrigin(part, own, bounds)
      const also = (part.placement.mode === 'at' && part.placement.also) || []
      list = [origin, ...also].map((move) => ({ turn: 0, move, bounds: shiftBounds(own, move) }))
    }
    instances.set(part.id, list)
    bounds.set(part.id, union(list.map((i) => i.bounds)))
  }

  const placed = new Map<string, Placed>()
  for (const part of order) {
    if (part.cut) continue
    const cuts = doc.parts.filter((c) => c.cut && c.placement.mode === 'face' && c.placement.target === part.id)
    const list = instances.get(part.id)!
    const describe = (p: Part) => [shapeKeyOf(p), instances.get(p.id)!.map((i) => [i.turn, i.move])]
    const key = JSON.stringify([part.id, describe(part), cuts.map(describe)])
    let entry = placedCache.get(key)
    if (!entry) {
      let solids = list.map((i) => place(shapes.get(shapeKeyOf(part))!, i))
      for (const cut of cuts) {
        const tools = instances.get(cut.id)!.map((i) => ({ solid: place(shapes.get(shapeKeyOf(cut))!, i), bounds: i.bounds }))
        solids = attempt(`${cut.name}: cutting into ${part.name}`, undefined, () => solids.map((solid, n) => {
          const near = tools.filter((t) => [0, 1, 2].every((k) => t.bounds.min[k] < list[n].bounds.max[k] && t.bounds.max[k] > list[n].bounds.min[k]))
          const out = near.reduce((s, t) => s.cut(t.solid), solid)
          if (near.length) check(out)
          return out
        }))
      }
      const compound = solids.length === 1 ? solids[0] : (makeCompound(solids.map((s) => s.clone())) as Shape3D)
      const size = bounds.get(part.id)!
      const mesh = compound.mesh(quality(size))
      entry = {
        key, solids, compound,
        built: {
          id: part.id, bounds: size, origin: list[0].move, copies: list.length,
          volume: solids.reduce((sum, s) => sum + measureVolume(s), 0),
          pieces: solids.reduce((sum, s) => sum + Math.max(1, s.solids.length), 0),
          positions: new Float32Array(mesh.vertices),
          normals: new Float32Array(mesh.normals),
          indices: new Uint32Array(mesh.triangles),
          edges: new Float32Array(compound.meshEdges(quality(size)).lines)
        }
      }
    }
    placed.set(part.id, entry)
  }
  // Keep only what the current document uses, plus recent ones for instant undo.
  const old = [...placedCache.values()].slice(-300)
  placedCache = new Map([...old.map((p) => [p.key, p] as const), ...[...placed.values()].map((p) => [p.key, p] as const)])
  shapeCache = new Map([...[...shapeCache].slice(-300), ...shapes])
  return doc.parts.map((p) => placed.get(p.id) ?? null)
}

export async function build(doc: CadDocument): Promise<BuiltPart[]> {
  await initKernel()
  return buildPlaced(doc).flatMap((p) => (p ? [p.built] : []))
}

/** STL is one merged solid ready to slice; 3MF and STEP keep parts separate and named. */
export async function exportModel(doc: CadDocument, format: ExportFormat, partIds: string[] | null): Promise<Uint8Array> {
  await initKernel()
  const all = buildPlaced(doc).flatMap((p, i) => (p ? [{ name: doc.parts[i].name, id: doc.parts[i].id, color: doc.parts[i].color, solids: p.solids, solid: p.compound }] : []))
  const chosen = partIds ? all.filter((p) => partIds.includes(p.id)) : all
  if (!chosen.length) throw new BuildError('There is nothing to export yet.')
  const fine = { tolerance: 0.01, angularTolerance: 0.1 }
  if (format === 'step') {
    const blob = exportSTEP(chosen.map((p) => ({ shape: p.solid.clone(), name: p.name, ...(p.color ? { color: p.color } : {}) })), { unit: 'MM' })
    return new Uint8Array(await blob.arrayBuffer())
  }
  if (format === '3mf') {
    return write3mf(chosen.map((p): NamedMesh => ({ name: p.name, color: p.color, ...weldMesh(p.solid.mesh(fine)) })))
  }
  const merged = attempt('Merging the parts', 'Try exporting them separately.', () => {
    const [first, ...rest] = chosen.flatMap((p) => p.solids)
    const s = rest.reduce((acc, p) => acc.fuse(p), first.clone())
    check(s)
    return s
  })
  return new Uint8Array(await merged.blobSTL({ ...fine, binary: true }).arrayBuffer())
}
