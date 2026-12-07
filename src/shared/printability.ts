import type { CadDocument, Vec3 } from './schema'
import type { BuiltPart } from './types'

export const sizeOf = (p: Pick<BuiltPart, 'bounds'>): Vec3 =>
  p.bounds.max.map((v, i) => v - p.bounds.min[i]) as Vec3

/** Parts that touch neither the print bed nor any other part. */
export function floatingParts(built: BuiltPart[]): BuiltPart[] {
  const near = 0.01
  return built.filter((a) => a.bounds.min[2] > near && !built.some((b) =>
    b !== a && [0, 1, 2].every((k) => a.bounds.min[k] <= b.bounds.max[k] + near && b.bounds.min[k] <= a.bounds.max[k] + near)))
}

/** Things that would go wrong on a printer. Reported to both the user and the AI. */
export function printWarnings(doc: CadDocument, built: BuiltPart[], bed: Vec3): { partId: string; message: string }[] {
  const warnings: { partId: string; message: string }[] = []
  const bedSorted = [...bed].sort((a, b) => a - b)
  for (const part of doc.parts) {
    const b = built.find((x) => x.id === part.id)
    if (!b) continue
    const size = sizeOf(b)
    const sorted = [...size].sort((x, y) => x - y)
    if (sorted.some((s, i) => s > bedSorted[i] + 1e-6)) {
      warnings.push({
        partId: part.id,
        message: `${part.name} is ${size.map((s) => Math.round(s * 10) / 10).join(' × ')} mm, too big for the ${bed.join(' × ')} mm print volume`
      })
    }
    if (sorted[0] < 0.4) {
      warnings.push({ partId: part.id, message: `${part.name} is thinner than 0.4 mm, about one nozzle width` })
    }
    if (b.pieces > b.copies) {
      warnings.push({ partId: part.id, message: `${part.name} is made of ${b.pieces} disconnected pieces` })
    }
  }
  return warnings
}
