import type { Piece } from './pieces'

const ON_TOP_ONLY = new Set<Piece['shape']>(['roof', 'roof_end', 'battlements', 'column', 'pyramid'])
const FLAT = new Set<Piece['shape']>(['window', 'door', 'wheel', 'tire', 'nose', 'spike', 'bar'])
const LYING = ['front', 'back', 'left', 'right']

/**
 * Small models make a few mistakes over and over that can't be what anyone meant. Fixing
 * them here is instant and certain; asking the model to try again is neither.
 */
export function repair(pieces: Piece[], isNew: (id: string) => boolean = () => true): Piece[] {
  const out: Piece[] = []
  for (const original of pieces) {
    const p: Piece = { ...original, sides: [...new Set(original.sides)], at: original.at.map(([a, b]) => [a, b]) }
    const host = out.find((q) => q.id === p.on)
    if (host && p.on !== 'ground') {
      const around = p.sides.filter((s) => LYING.includes(s))
      // Pieces that were already in a design are where they belong.
      if (!isNew(p.id)) { /* only overlaps can have appeared, from resizing */ }
      else if (ON_TOP_ONLY.has(p.shape) && !p.cut) standOnTop(p, host)
      else if (around.length && !FLAT.has(p.shape) && !p.cut) {
        const reach = around.some((s) => s === 'front' || s === 'back') ? host.deep : host.wide
        const face = around.some((s) => s === 'front' || s === 'back') ? host.wide : host.deep
        // "Walls on the front, back, left and right of the base" means walls standing on the base.
        const copiesOfAMass = around.length > 1 && p.deep > 8 && p.deep > reach * 0.3
        // "The truck bed on the right of the chassis", wider than the chassis is deep, lies along it instead.
        const tooWide = !host.cut && p.wide > face * 1.35 && p.deep > 8
        if (copiesOfAMass || tooWide) standOnTop(p, host)
      }
      p.at = withoutOverlaps(p.at.map(([a, b]) => [clamp(a), clamp(b)]), p, host)
    }
    out.push(p)
  }
  return out
}

const clamp = (n: number) => Math.max(0, Math.min(100, n))

function standOnTop(p: Piece, host: Piece) {
  const around = p.sides.filter((s) => LYING.includes(s))
  if (!around.length) return void (p.sides = ['top'])
  const ends = p.at.some(([a]) => a < 35) && p.at.some(([a]) => a > 65)
  const small = p.wide < host.wide * 0.45
  if (around.length > 2 && ends && small) p.at = [[0, 0], [100, 0], [0, 100], [100, 100]] // corner towers
  else if (around.length === 1) p.at = [[around[0] === 'left' ? 0 : around[0] === 'right' ? 100 : 50, around[0] === 'front' ? 0 : around[0] === 'back' ? 100 : 50]]
  else if (around.length > 2 || !ends) p.at = [[50, 50]]
  p.sides = ['top']
}

/** Two wheels can't share a place. Keep the first of any that would collide. */
function withoutOverlaps(at: Piece['at'], p: Piece, host: Piece): Piece['at'] {
  const upright = p.sides.some((s) => LYING.includes(s))
  const sideways = p.sides.every((s) => s === 'left' || s === 'right')
  const roomAcross = (upright && sideways ? host.deep : host.wide) - p.wide
  const roomUp = upright ? host.tall - p.tall : host.deep - p.deep
  const kept: Piece['at'] = []
  for (const [a, b] of at) {
    const clash = kept.some(([c, d]) =>
      (Math.abs(a - c) / 100) * Math.abs(roomAcross) < p.wide * 0.9 && (Math.abs(b - d) / 100) * Math.abs(roomUp) < (upright ? p.tall : p.deep) * 0.9)
    if (!clash) kept.push([a, b])
  }
  return kept
}
