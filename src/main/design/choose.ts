import { EXAMPLES, type Example } from './examples'

/** Plain engineering parts. These are built to exact sizes, not adapted from a model. */
const PLAIN = /\b(box|cube|block|cylinder|tube|pipe|ring|washer|disc|disk|plate|sheet|bar|rod|cone|sphere|ball|bracket|angle|channel|spacer|standoff|flange|hook|knob|tray|bin|cup|lid|cap|peg|pin|wedge|ramp|hexagon|prism|nut|bolt|screw|adapter|clip|clamp|mount|hinge|gear|holder|stand|coaster|handle|shelf bracket|plinth|post|circle|square|rectangle|triangle|hole)s?\b/i
/** Words that start a new thing rather than change the one on screen. */
export const NEW_THING = /\b(make|build|create|design|model|draw|generate|give|want|need|like|print)\b(?!\s+(it|this|that|the|them|these|its)\b)|^\s*an?\b/i

/** What's being asked for, without "with a garage" or "on a hill", which name other things. */
export const subject = (text: string) => text.toLowerCase().replace(/\b(with|on|in|for|next to|beside|that|which|and|having|standing|made of|like)\b.*/s, '')
const mentions = (text: string, word: string) => text.matchAll(new RegExp(`\\b${word.replace(' ', '[ -]?')}(s|es)?\\b`, 'g'))

export interface Choice { example: Example; certain: boolean }

/** The example named by the request, if any. A phrase beats a word, and the last word wins: a dog house is a house. */
export function exampleFor(text: string): Example | null {
  let best: { example: Example; score: number } | null = null
  const said = subject(text)
  for (const example of EXAMPLES) for (const word of example.words) for (const m of mentions(said, word)) {
    const score = m.index + m[0].length + (word.includes(' ') ? 1000 : 0)
    if (!best || score > best.score) best = { example, score }
  }
  if (!best) return null
  // "A box for my house keys" was cut to "a box"; "a block house" is still a house.
  return best.example
}

/** Could this be a thing we've no example named for, like "a hamburger"? Then it's worth asking the AI for the closest. */
export const mightBeAThing = (text: string) => NEW_THING.test(text) && !PLAIN.test(subject(text)) && !exampleFor(text)
