import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import initOC from 'replicad-opencascadejs'
import {
  draw, drawPolysides, exportSTEP, getOC, makeBaseBox, makeCylinder, makeSphere, measureVolume, setOC,
  type Shape3D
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
    if (p.placement.mode === 'against') {
      const target = byId.get(p.placement.target)
      if (!target) throw new BuildError(`${p.name} is placed against "${p.placement.target}", which doesn't exist.`)
      visit(target)
    }
    done.add(p.id)
    out.push(p)
  }
  parts.forEach(visit)
  return out
}

function resolveOrigin(part: Part, own: Bounds, boundsById: Map<string, Bounds>): Vec3 {
  const p = part.placement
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

interface Placed { key: string; solid: Shape3D; built: BuiltPart }
let shapeCache = new Map<string, Shape3D>()
let placedCache = new Map<string, Placed>()

function buildPlaced(doc: CadDocument): Placed[] {
  const shapes = new Map<string, Shape3D>()
  const placed = new Map<string, Placed>()
  const bounds = new Map<string, Bounds>()
  for (const part of placementOrder(doc.parts)) {
    const shapeKey = JSON.stringify([part.base, part.features, part.rotate])
    const local = shapes.get(shapeKey) ?? shapeCache.get(shapeKey) ?? makePart(part)
    shapes.set(shapeKey, local)

    const origin = resolveOrigin(part, boundsOf(local), bounds)
    const key = part.id + shapeKey + origin.join()
    let entry = placedCache.get(key)
    if (!entry) {
      const solid = move(local, origin)
      const size = boundsOf(solid)
      const diagonal = Math.hypot(...size.max.map((v, i) => v - size.min[i]))
      const quality = { tolerance: Math.min(0.1, Math.max(0.005, diagonal / 2000)), angularTolerance: 0.2 }
      const mesh = solid.mesh(quality)
      entry = {
        key, solid,
        built: {
          id: part.id, bounds: size, origin,
          volume: measureVolume(solid),
          pieces: Math.max(1, solid.solids.length),
          positions: new Float32Array(mesh.vertices),
          normals: new Float32Array(mesh.normals),
          indices: new Uint32Array(mesh.triangles),
          edges: new Float32Array(solid.meshEdges(quality).lines)
        }
      }
    }
    placed.set(part.id, entry)
    bounds.set(part.id, entry.built.bounds)
  }
  // Keep only what the current document uses, plus the previous one for instant undo.
  const old = [...placedCache.values()].slice(-200)
  placedCache = new Map([...old.map((p) => [p.key, p] as const), ...[...placed.values()].map((p) => [p.key, p] as const)])
  shapeCache = new Map([...[...shapeCache].slice(-200), ...shapes])
  return doc.parts.map((p) => placed.get(p.id)!)
}

export async function build(doc: CadDocument): Promise<BuiltPart[]> {
  await initKernel()
  return buildPlaced(doc).map((p) => p.built)
}

/** STL is one merged solid ready to slice; 3MF and STEP keep parts separate and named. */
export async function exportModel(doc: CadDocument, format: ExportFormat, partIds: string[] | null): Promise<Uint8Array> {
  await initKernel()
  const all = buildPlaced(doc).map((p, i) => ({ name: doc.parts[i].name, id: doc.parts[i].id, solid: p.solid }))
  const chosen = partIds ? all.filter((p) => partIds.includes(p.id)) : all
  if (!chosen.length) throw new BuildError('There is nothing to export yet.')
  const quality = { tolerance: 0.01, angularTolerance: 0.1 }
  if (format === 'step') {
    const blob = exportSTEP(chosen.map((p) => ({ shape: p.solid.clone(), name: p.name })), { unit: 'MM' })
    return new Uint8Array(await blob.arrayBuffer())
  }
  if (format === '3mf') {
    return write3mf(chosen.map((p): NamedMesh => ({ name: p.name, ...weldMesh(p.solid.mesh(quality)) })))
  }
  const merged = attempt('Merging the parts', 'Try exporting them separately.', () => {
    const s = chosen.slice(1).reduce((acc, p) => acc.fuse(p.solid), chosen[0].solid.clone())
    check(s)
    return s
  })
  return new Uint8Array(await merged.blobSTL({ ...quality, binary: true }).arrayBuffer())
}
