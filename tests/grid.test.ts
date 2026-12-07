import { expect, it } from 'vitest'
import { gridFor } from '../src/shared/grid'

const ft = 304.8
const part = (x: number, y: number, cx = 0) => [{ bounds: { min: [cx - x / 2, -y / 2, 0], max: [cx + x / 2, y / 2, 10] } }] as Parameters<typeof gridFor>[1]

it('gives a 2 ft part on a 1 ft bed at least a 3 ft grid', () => {
  const g = gridFor([ft, ft, ft], part(2 * ft, 2 * ft))
  expect(g.width).toBeGreaterThanOrEqual(3 * ft)
  expect(g.depth).toBeGreaterThanOrEqual(3 * ft)
  expect(g.width).toBeLessThan(3.5 * ft)
})
it('stays the size of the print bed for small parts', () => {
  expect(gridFor([256, 200, 256], part(40, 40))).toEqual({ width: 256, depth: 200, step: 10 })
  expect(gridFor([256, 256, 256], [])).toEqual({ width: 256, depth: 256, step: 10 })
})
it('reaches parts that are off to one side', () => {
  expect(gridFor([256, 256, 256], part(100, 100, 500)).width / 2).toBeGreaterThanOrEqual(550 * 1.5)
})
it('keeps the number of lines sensible at any size', () => {
  for (const size of [1, 500, 5000, 100_000]) {
    const g = gridFor([256, 256, 256], part(size, size))
    expect(g.width / g.step).toBeLessThanOrEqual(62)
  }
})
