import { expect, it } from 'vitest'
import { pieceSchema, SHAPES, toParts } from '../src/main/design/pieces'
import { build } from '../src/main/kernel/build'

const piece = (extra: object) => pieceSchema.parse({ id: 'p', shape: 'box', wide: 30, deep: 20, tall: 24, on: 'ground', at: [[0, 0]], color: 'red', ...extra })
const wall = piece({ id: 'wall', wide: 100, deep: 60, tall: 60 })
const make = async (...pieces: ReturnType<typeof piece>[]) => {
  const parts = pieces.flatMap((p) => toParts(p, pieces))
  return { parts, built: await build({ format: 'ai-cad', version: 1, parts }) }
}

it.each(SHAPES)('%s builds at small, normal and large sizes, about the size asked for', async (shape) => {
  for (const k of [0.15, 1, 8]) {
    const { built } = await make(wall, piece({ shape, wide: 24 * k, deep: (['window', 'door'].includes(shape) ? Math.max(1, 2 * k) : 20 * k), tall: 24 * k, on: 'wall', sides: ['front'] }))
    const { min, max } = built[1].bounds
    expect(max[0] - min[0], `${shape} x${k}`).toBeLessThanOrEqual(24 * k + 2.5)
    expect(max[0] - min[0], `${shape} x${k}`).toBeGreaterThan(24 * k * 0.8 - 0.1)
    expect(built.every((b) => b.volume > 0 && b.pieces <= b.copies)).toBe(true)
  }
})
it('sits on the ground, centred', async () => {
  for (const shape of SHAPES.filter((s) => !['window', 'fin', 'prow'].includes(s))) {
    const { min, max } = (await make(piece({ shape, wide: 20, deep: 20, tall: 20 }))).built[0].bounds
    expect(min[2], shape).toBeCloseTo(0, 1)
    expect(Math.abs(min[0] + max[0]), shape).toBeLessThan(0.1)
    expect(Math.abs(min[1] + max[1]), shape).toBeLessThan(0.1)
  }
})
it('boards, rounding and hollow work', async () => {
  for (const extra of [{ lines: 'across' }, { lines: 'up' }, { round: 3 }, { round: 9, tall: 4 }, { hollow: 2 }]) {
    const b = (await make(piece(extra))).built[0]
    expect(b.volume).toBeLessThan(30 * 20 * (('tall' in extra && extra.tall) || 24))
  }
})
it('puts a door at the back of the doorway it is attached to', async () => {
  const { built, parts } = await make(wall, piece({ id: 'doorway', wide: 20, deep: 5, tall: 30, on: 'wall', sides: ['front', 'back'], at: [[50, 0]], cut: true }),
    piece({ id: 'leaf', wide: 18, deep: 1, tall: 28, on: 'doorway', sides: ['front'] }))
  expect(parts[2].placement).toMatchObject({ target: 'wall', sides: ['front', 'back'], at: [[50, 0]] })
  expect(built[1].bounds.min[1]).toBeCloseTo(-26, 1)
})

it('turns details with the copy they are on: hubs face outwards on both flanks', async () => {
  const { built } = await make(wall, piece({ id: 'w', shape: 'wheel', wide: 20, deep: 5, tall: 20, on: 'wall', sides: ['front', 'back'] }), piece({ id: 'hub', shape: 'wheel', wide: 6, deep: 2, tall: 6, on: 'w', sides: ['front'] }))
  expect(built[2].bounds.min[1]).toBeCloseTo(-37, 3)
  expect(built[2].bounds.max[1]).toBeCloseTo(37, 3)
})
