import type { Vec3 } from './schema'
import type { BuiltPart } from './types'

export interface Grid { width: number; depth: number; step: number }

/**
 * The floor grid is the print bed, or 1.5 times the model when that's bigger.
 * It's centred on the origin, so it's sized from the model's furthest reach.
 */
export function gridFor(bed: Vec3, built: Pick<BuiltPart, 'bounds'>[]): Grid {
  const reach = Math.max(0, ...built.flatMap(({ bounds: { min, max } }) => [min[0], min[1], max[0], max[1]].map(Math.abs)))
  const needed = reach * 2 * 1.5
  const largest = Math.max(needed, bed[0], bed[1])
  // Bigger squares for bigger models, so there are never too many lines to read.
  let step = 10
  for (const factor of [5, 2, 5, 2, 5, 2]) if (largest / step > 60) step *= factor
  const size = Math.ceil(needed / (2 * step) - 1e-9) * 2 * step
  return { width: Math.max(bed[0], size), depth: Math.max(bed[1], size), step }
}
