/** All geometry is stored in millimetres. This module is the only place units are converted. */
export type Unit = 'mm' | 'in'

const MM_PER: Record<string, number> = {
  mm: 1, cm: 10, m: 1000,
  in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4, '″': 25.4, '”': 25.4,
  ft: 304.8, foot: 304.8, feet: 304.8, "'": 304.8, '′': 304.8, '’': 304.8
}

const NUMBER = String.raw`\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+(?:\.\d*)?|\.\d+`
const UNIT = String.raw`mm|cm|m|inches|inch|in|ft|foot|feet|["″”'′’]`

function parseNumber(text: string): number {
  return text.split(/[\s-]+/).reduce((sum, piece) => {
    const [n, d] = piece.split('/')
    return sum + (d === undefined ? Number(n) : Number(n) / Number(d))
  }, 0)
}

/** Remove floating point dust (1 nanometre resolution). */
export const clean = (n: number): number => Math.round(n * 1e6) / 1e6 || 0

/**
 * Parse "10", "10mm", "1 ft", "1' 6\"", "1 1/2 in", "-3/4in" to millimetres.
 * Returns null when the text isn't a length.
 */
export function parseLength(input: string | number, defaultUnit: Unit = 'mm'): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? clean(input * MM_PER[defaultUnit]) : null
  let text = input.trim().toLowerCase()
  const sign = text.startsWith('-') ? -1 : 1
  text = text.replace(/^[+-]\s*/, '')
  if (!text) return null

  const token = new RegExp(String.raw`\s*(${NUMBER})\s*(${UNIT})?\s*`, 'y')
  let total = 0
  let count = 0
  let missingUnit = false
  while (token.lastIndex < text.length) {
    const match = token.exec(text)
    if (!match) return null
    if (!match[2]) missingUnit = true
    total += parseNumber(match[1]) * MM_PER[match[2] ?? defaultUnit]
    count++
  }
  // "1 ft 6" is ambiguous; refuse it rather than guess.
  if (count > 1 && missingUnit) return null
  return Number.isFinite(total) ? clean(sign * total) : null
}

export function formatLength(mm: number, unit: Unit): string {
  const value = mm / MM_PER[unit]
  return String(Number(value.toFixed(unit === 'mm' ? 3 : 4)) || 0)
}
