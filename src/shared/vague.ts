import type { Unit } from './units'

export interface Question { text: string; options: string[] }

const AMOUNT = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|\w+teen|\w+ty|hundred|half|quarter|third|twice|double|triple|bit|little|slightly|touch|tad|much as|same|match\w*|equal|than|until|flush|percent)\b/i
const CHANGE = /\b(bigger|larger|smaller|taller|shorter|longer|wider|narrower|thicker|thinner|deeper|shallower)\b/i

/**
 * "Make it thinner" says what but not how much. The answer can only come from the user,
 * so ask straight away instead of spending several seconds on an AI that might guess.
 */
export function missingAmount(text: string, unit: Unit): Question | null {
  // Longer requests usually carry the answer in their own words.
  if (AMOUNT.test(text) || text.trim().split(/\s+/).length > 9) return null
  const change = text.match(CHANGE)?.[1].toLowerCase()
  if (change === 'bigger' || change === 'larger') return { text: `How much ${change}?`, options: ['10% bigger', '50% bigger', 'Twice as big'] }
  if (change === 'smaller') return { text: 'How much smaller?', options: ['10% smaller', '25% smaller', 'Half the size'] }
  if (change) return { text: `How much ${change}?`, options: unit === 'in' ? ['1/16 in', '1/8 in', '1/4 in'] : ['1 mm', '2 mm', '5 mm'] }
  if (/\b(change|adjust|resize|modify)\b/i.test(text) && !/\b(to|into|so|with|from|for)\b/i.test(text)) {
    return { text: 'What should it be?', options: [] }
  }
  return null
}

/** "The second one" means the second suggestion, which is how people answer out loud. */
export function pickOption(answer: string, options: string[]): string {
  const said = answer.trim().toLowerCase().match(/^(?:the )?(first|second|third|fourth|last)(?: one| option)?[.!]?$/)?.[1]
  if (!said) return answer
  return (said === 'last' ? options.at(-1) : options[['first', 'second', 'third', 'fourth'].indexOf(said)]) ?? answer
}
