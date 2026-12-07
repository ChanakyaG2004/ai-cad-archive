import type { Part } from './schema'

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? []

/**
 * "Delete the post" when there are two posts. Guessing wrong here changes the wrong part,
 * so the app checks instead of relying on the AI to notice. Returns the parts it could be,
 * or nothing when it's clear.
 */
export function unclearPart(text: string, parts: Part[], selectedId: string | null): Part[] {
  const said = words(text)
  for (let i = 0; i + 1 < said.length; i++) {
    if (!['the', 'this', 'that'].includes(said[i])) continue
    // The noun may follow a description: "the tall post".
    for (const noun of said.slice(i + 1, i + 4)) {
      const matches = parts.filter((p) => words(p.name).includes(noun))
      if (matches.length < 2) continue
      if (matches.some((p) => p.id === selectedId)) return []
      // Any word that fits some of them but not others already says which: "the left post", "box 2".
      const distinguishing = said.some((w) => {
        const fits = matches.filter((p) => words(p.name).includes(w) || words(p.id.replace(/_/g, ' ')).includes(w)).length
        return fits > 0 && fits < matches.length
      })
      return distinguishing ? [] : matches
    }
  }
  return []
}

/** Labels for the choices, told apart even when two parts have the same name. */
export const partLabels = (parts: Part[]): string[] =>
  parts.map((p) => (parts.some((q) => q !== p && q.name.toLowerCase() === p.name.toLowerCase()) ? `${p.name} (${p.id})` : p.name))
