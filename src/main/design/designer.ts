import { z } from 'zod'
import type { CadDocument, Part } from '../../shared/schema'
import { parseLength } from '../../shared/units'
import { grammarSchema } from '../grammar'
import { chat, type ChatMessage } from '../ollama'
import type { Session } from '../session'
import { AgentError, jsonSchema, type AgentContext } from '../tools'
import { applyChange, changeSchema } from './change'
import { exampleFor, mightBeAThing, NEW_THING, subject } from './choose'
import { EXAMPLES, type Example } from './examples'
import { LIMITS, pieceSchema, SUB_PARTS, toParts, type Piece } from './pieces'
import { DESIGN_SYSTEM } from './prompt'
import { repair } from './repair'

const replySchema = z.object({
  plan: z.string(),
  size: z.object({ wide: z.number().optional(), deep: z.number().optional(), tall: z.number().optional() }).optional(),
  change: z.array(changeSchema).default(() => []),
  remove: z.array(z.string()).default(() => []),
  add: z.array(pieceSchema).default(() => []),
  reply: z.string()
})
const FORMAT = { ...(grammarSchema(jsonSchema(replySchema)) as object), required: ['plan', 'change', 'remove', 'add', 'reply'] }
/**
 * Picks the example to start from when the request names none of them. Titles alone weren't enough:
 * "a kangaroo" came back "none", though the dog is a fine start, so each example lists what it is used for.
 */
export const CLOSEST_SYSTEM = `You choose the starting point for a 3D model. Answer with JSON {"closest": ...}.
Any creature, character, vehicle, building, piece of furniture or toy has a good starting point below: the model with the most similar body plan, even if it is a different kind of thing. A four-legged or long-bodied animal starts from the dog, anything that flies from a plane, a figure from the robot or the snowman.
Answer "none" only for a plain functional part (bracket, holder, organizer, box, plate, hook, mount, case for a device) or a simple shape.
${EXAMPLES.map((e) => `${e.title}: ${e.words.slice(0, 12).join(', ')}`).join('\n')}`

type Axis = 'wide' | 'deep' | 'tall'
const AXES: Record<Axis, 0 | 1 | 2> = { wide: 0, deep: 1, tall: 2 }
type Context = AgentContext & { model: string }

/** Detailed models: starts from a well-made example, or the design on screen, and has the AI change it. */
export class Designer {
  constructor(private session: Session) {}

  /** The example to start from, 'edit' to change the design on screen, or null for a plain part. */
  async route(text: string, ctx: Context): Promise<Example | 'edit' | null> {
    const { doc } = this.session
    const named = NEW_THING.test(text) ? exampleFor(text) : null
    if (doc.design?.length) return named && replaces(text, current(doc)) ? named : 'edit'
    if (doc.parts.length) return null
    if (named) return named
    if (!mightBeAThing(text)) return null
    ctx.emit({ type: 'status', text: 'Thinking' })
    const content = await chat([{ role: 'system', content: CLOSEST_SYSTEM }, { role: 'user', content: text }],
      { type: 'object', properties: { closest: { enum: [...EXAMPLES.map((e) => e.title), 'none'] } }, required: ['closest'] }, ctx, { temperature: 0, limit: 60 })
    try {
      const { closest } = JSON.parse(content) as { closest: string }
      return EXAMPLES.find((e) => e.title === closest) ?? null
    } catch {
      return null
    }
  }

  async run(text: string, from: Example | 'edit', ctx: Context): Promise<{ reply: string; assumptions: string[] }> {
    const fresh = from !== 'edit'
    const before = this.session.doc
    const start: Piece[] = fresh ? from.pieces.map((p) => pieceSchema.parse(p)) : current(before)
    // "A house with a 30 mm wide door" and "make the window 20 mm wide" give a size, but not of the whole model.
    const aboutAPiece = !fresh && mentionsPiece(text, start)
    const stated = statedSize(fresh ? mainClause(text) : text)
    const wanted = aboutAPiece ? null : stated
    const extras = fresh ? [] : added(before)
    // Sub-parts the user deleted by hand, like a door's knob, stay deleted.
    const omit = fresh ? new Set<string>() : deletedSubParts(before, start)
    const factor = fresh || ctx.selectedId || aboutAPiece ? null : wholeScale(text, wanted && wanted.mm / this.extent(start)[AXES[wanted.axis]])
    if (factor) {
      ctx.emit({ type: 'status', text: 'Building' })
      await this.show(scaleAll(start, factor), extras, omit, ctx)
      return { reply: `Now ${this.extent(start).map((n) => Math.round(n)).join(' × ')} mm.`, assumptions: [] }
    }
    const name = fresh ? from.title.replace(/,.*/, '') : ''
    if (fresh) {
      // Something to look at straight away, while the AI works out the changes.
      ctx.emit({ type: 'status', text: `Starting from ${name}` })
      await this.show(start, [], omit, ctx)
      // "A house" or "a castle 200 mm wide" asks for nothing the example doesn't already have.
      if (onlyTheExample(text, from)) {
        if (wanted) await this.scaleTo(start, wanted, [], omit, ctx)
        return { reply: `Here's ${name}. Tell me what to change.`, assumptions: wanted ? [] : [`About ${Math.round(Math.max(...this.extent(start)))} mm overall`] }
      }
    }

    const selected = fresh ? undefined : pieceOf(ctx.selectedId, start)
    const messages: ChatMessage[] = [
      { role: 'system', content: DESIGN_SYSTEM },
      { role: 'user', content: `DESIGN is ${fresh ? from.title : 'the model on screen'}\n${JSON.stringify(start)}\n${selected ? `SELECTED: ${selected.id}\n` : ''}\nUser: ${text}` }
    ]
    for (let attempt = 0; attempt < 2; attempt++) {
      let content: string
      try {
        content = await chat(messages, FORMAT, ctx, { temperature: attempt ? 0.5 : 0, limit: 5000 })
      } catch (e) {
        // Out of time while adapting a new example: the example itself is still a good answer.
        if (fresh && (ctx.signal.reason as Error | undefined)?.name === 'TimeoutError') return { reply: `Here's ${name} to start from. Tell me what to change.`, assumptions: [] }
        throw e
      }
      ctx.signal.throwIfAborted()
      let problem: string
      const reply = parse(content)
      if (typeof reply === 'string') problem = reply
      else {
        reply.remove = keptAnyway(reply, start, text)
        const changed = applyChange(start, reply)
        const added = new Set(reply.add.map((p) => p.id))
        const pieces = repair(changed, (id) => added.has(id))
        // Repairs reorder and tidy pieces even when nothing was asked for, so look at what the AI asked for too.
        const same = (!reply.change.length && !reply.remove.length && !reply.add.length) || JSON.stringify(pieces) === JSON.stringify(start)
        // The exact size the user said, when it is for the whole model. A request that also names a piece
        // ("make the roof red and the house 200 mm wide") counts only if the AI read it the same way.
        const agreed = stated && reply.size && Math.abs((reply.size[stated.axis] ?? NaN) - stated.mm) <= stated.mm * 0.02
        const size = fresh ? wanted : (wanted && reply.size) || agreed ? stated : null
        if (pieces.length && (!same || fresh || size)) {
          ctx.emit({ type: 'status', text: 'Building' })
          // A hand edit survives, unless the AI was just asked to change that same piece.
          const touched = new Set([...reply.change.map((c) => c.id), ...reply.remove, ...added])
          const kept = fresh ? [] : overrides(before, start).filter((part) => !touched.has(pieceOf(part.id, start)?.id ?? part.id))
          const { left, dropped } = await this.show(pieces, [...kept, ...extras], omit, ctx)
          if (size) await this.scaleTo(left, size, extras, omit, ctx)
          return {
            // When it left a new example as it was, its reply is usually "It's already a house".
            reply: fresh && same ? `Here's ${name}.` : reply.reply.trim() || 'Done.',
            assumptions: [
              ...(fresh && !wanted ? [`About ${Math.round(Math.max(...this.extent(left)))} mm overall`] : []),
              ...dropped.map((p) => `Left out ${p.id.replace(/_/g, ' ')}, which couldn't be built`)
            ]
          }
        }
        problem = 'Nothing in the design changed, so the request was not carried out.'
      }
      messages.push({ role: 'assistant', content }, { role: 'user', content: `${problem} Send the complete JSON again.` })
    }
    if (fresh) return { reply: `Here's ${from.title.replace(/,.*/, '')} to start from. Tell me what to change.`, assumptions: [] }
    throw new AgentError("I couldn't work out that change, so nothing was changed. Try naming the piece, like “make the roof steeper”.")
  }

  /** Overall size of what the pieces made, leaving out parts the user added themselves. */
  private extent(pieces: Piece[]): [number, number, number] {
    const made = madeIds(pieces)
    const all = this.session.built.filter((b) => made.has(b.id))
    return [0, 1, 2].map((k) => Math.max(...all.map((b) => b.bounds.max[k])) - Math.min(...all.map((b) => b.bounds.min[k]))) as [number, number, number]
  }

  private async scaleTo(pieces: Piece[], { axis, mm }: { axis: Axis; mm: number }, keep: Part[], omit: Set<string>, ctx: Context) {
    const factor = mm / this.extent(pieces)[AXES[axis]]
    if (Number.isFinite(factor) && Math.abs(factor - 1) > 0.002) await this.show(scaleAll(pieces, factor), keep, omit, ctx)
  }

  /**
   * Builds the pieces. One that can't be built is left out rather than losing the whole model.
   * keep: parts to use instead of the generated ones with the same id, or as well (the user's own).
   */
  private async show(pieces: Piece[], keep: Part[], omit: Set<string>, ctx: Context): Promise<{ left: Piece[]; dropped: Piece[] }> {
    let left = pieces
    const dropped: Piece[] = []
    const drop = (p: Piece) => {
      dropped.push(p)
      const gone = new Set([p.id])
      left = left.filter((q) => !gone.has(q.id) && !(gone.has(q.on) && gone.add(q.id)))
    }
    for (;;) {
      ctx.signal.throwIfAborted()
      const owner = new Map<string, Piece>()
      let parts: Part[] = []
      let bad: Piece | undefined
      for (const p of left) {
        try {
          for (const part of toParts(p, left)) {
            // An added piece named like another's sub-part ("front_door_leaf") can't share its id.
            if (parts.some((q) => q.id === part.id)) throw new Error(`${part.id} is taken`)
            parts.push(keep.find((k) => k.id === part.id) ?? part)
            owner.set(part.name, p)
          }
        } catch { bad = p; break }
      }
      if (!bad) {
        // Parts the user added themselves stay as they are.
        parts.push(...keep.filter((k) => !parts.some((p) => p.id === k.id) && !pieceOf(k.id, [...left, ...dropped])))
        parts = withoutDeleted(parts, omit)
        const ours = (p: Part) => !keep.includes(p)
        try {
          await this.session.putDesign(parts, left)
          // Wheels and feet hang below the body they're on. Lift the design so its lowest point is on the bed;
          // what the user placed themselves, or already lifted last time, stays where it is.
          const low = Math.min(...this.session.built.filter((b) => parts.some((p) => p.id === b.id && ours(p))).map((b) => b.bounds.min[2]))
          if (Number.isFinite(low) && low < -0.01) {
            parts = parts.map((p) => {
              if (p.placement.mode !== 'at' || !ours(p)) return p
              const up = ([x, y, z]: [number, number, number]): [number, number, number] => [x, y, Math.round((z - low) * 1000) / 1000]
              return { ...p, placement: { ...p.placement, position: up(p.placement.position), ...(p.placement.also ? { also: p.placement.also.map(up) } : {}) } }
            })
            await this.session.putDesign(parts, left)
          }
          return { left, dropped }
        } catch (e) {
          const message = e instanceof Error ? e.message : ''
          bad = [...owner].filter(([name]) => message.startsWith(name)).sort((a, b) => b[0].length - a[0].length)[0]?.[1]
          if (!bad) throw e
        }
      }
      if (dropped.length >= 8 || left.length <= 1) throw new AgentError("I couldn't get that to build, so nothing was changed. Try asking for something a little simpler.")
      drop(bad)
    }
  }
}

function parse(content: string): z.output<typeof replySchema> | string {
  let json: Record<string, unknown>
  try {
    json = JSON.parse(content)
  } catch {
    return 'The JSON was incomplete. Use fewer pieces.'
  }
  // One bad piece shouldn't cost the rest.
  const good = (list: unknown, schema: z.ZodType) => (Array.isArray(list) ? list.filter((x) => schema.safeParse(x).success) : [])
  const result = replySchema.safeParse({ ...json, add: good(json.add, pieceSchema), change: good(json.change, changeSchema) })
  return result.success ? result.data : z.prettifyError(result.error)
}

/** "Make it twice as big" and "make it 200 mm wide" are arithmetic, so they're instant and exact. */
export function wholeScale(text: string, toSize: number | null): number | null {
  const said = text.split('\n').map((l) => l.replace(/^They answered: /, '')).filter((l) => !l.startsWith('You asked:')).join(' ')
  if (!/\b(it|this|whole thing|everything|the model)\b/i.test(said) || said.split(/\s+/).length > 12) return null
  if (toSize) return toSize
  const percent = said.match(/(\d+)\s*(?:%|percent) (bigger|larger|smaller)/i)
  if (percent) return 1 + (Number(percent[1]) / 100) * (/smaller/i.test(percent[2]) ? -1 : 1) || null
  if (/\b(twice|double|two times)\b.*\b(big|size|large)|\bdouble (it|the size)/i.test(said)) return 2
  if (/\bhalf (the size|as big)|\bhalve\b/i.test(said)) return 0.5
  return null
}

/** The pieces a model is built around. The instructions say never to remove them; the model sometimes does. */
const MAIN = new Set(['body', 'head', 'walls', 'legs', 'wheels', 'hull', 'fuselage'])

/**
 * What the AI asked to remove, less what it can't have meant: a piece it also gave new sizes (it
 * resized the kangaroo's head and removed it in the same reply), and the main masses, unless the user
 * asked for that themselves ("without wheels", "remove the head").
 */
export function keptAnyway(reply: { change: { id: string }[]; remove: string[] }, pieces: Piece[], text: string): string[] {
  const resized = new Set(reply.change.map((c) => c.id))
  const asked = (word: string) => new RegExp(`\\b(remove|delete|without|no|take off|get rid of)\\b[^.]*\\b${word.replace(/s$/, '')}`, 'i').test(text)
  return reply.remove.filter((id) => {
    if (resized.has(id)) return false
    const main = id.split('_').find((w) => MAIN.has(w))
    return !main || !pieces.some((p) => p.id === id) || asked(main)
  })
}

/** Words that change what's there rather than ask for something new. */
const CHANGING = /\b(bigger|larger|smaller|taller|shorter|longer|wider|narrower|thicker|thinner|deeper|shallower|higher|lower|steeper|flatter|darker|lighter|brighter|colou?r|paint|remove|delete|move|turn|rotate|resize)\b/i

/**
 * "Make me a castle" replaces the house on screen. "Make a door in the castle", "make towers taller"
 * and "make bed longer" don't: they name a piece that is there, or ask for a change.
 */
export const replaces = (text: string, pieces: Piece[]) =>
  !/\b(it|this|that|the|add|another|also|more)\b/i.test(text) && !CHANGING.test(text) && !mentionsPiece(subject(text), pieces)

const GENERIC = new Set(['front', 'back', 'left', 'right', 'top', 'bottom', 'side', 'small', 'big', 'main', 'upper', 'lower', 'middle', 'outer', 'inner', 'more', 'other'])
const forms = (word: string) => [word, word.replace(/s$/, ''), word.replace(/es$/, '')]

/** Does the text name one of the pieces, like "door" for front_door or "tower" for towers? */
export function mentionsPiece(text: string, pieces: Piece[]): boolean {
  const said = new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap(forms))
  return pieces.some((p) => p.id.split('_').some((w) => w.length >= 3 && !GENERIC.has(w) && forms(w).some((f) => said.has(f))))
}

/** The thing asked for, without the details that follow it: "a house 120 mm wide" of "... with a 30 mm wide door". */
const mainClause = (text: string) => text.replace(/\b(with|having|plus|next to|beside|and an?)\b.*/is, '')

const SIZE = /(\d+(?:[\s-]+\d+\/\d+|\/\d+|\.\d+)?)[\s-]*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|inch(?:es)?|in|"|ft|foot|feet)[\s-]*(wide|long|in length|tall|high|in height|deep)\b/i
const FILLER = /\b(a|an|the|me|my|us|i|we|please|can|could|would|will|you|make|build|create|design|model|draw|generate|give|want|need|like|print|of|some|one|nice|cool|good|looking|simple|basic|new|just|lets?|let's|to|for|that|is|be|thanks?|thank)\b/gi

/** Does the request name the example and nothing more, apart from an overall size? Then the AI has nothing to change. */
export function onlyTheExample(text: string, example: Example): boolean {
  let rest = text.toLowerCase().replace(new RegExp(SIZE.source, 'gi'), ' ')
  // Only the word for what the example is: "a police car" still needs the AI to add the siren.
  rest = rest.replace(new RegExp(`\\b${example.words[0].replace(' ', '[ -]?')}(s|es)?\\b`, 'g'), ' ')
  return !rest.replace(FILLER, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
}

/** "120 mm wide", "8 inches tall". Anything else about size is up to the AI. */
export function statedSize(text: string): { axis: Axis; mm: number } | null {
  const m = text.match(SIZE)
  if (!m) return null
  const unit = m[2].toLowerCase().replace(/^milli.*/, 'mm').replace(/^centi.*/, 'cm')
  const mm = parseLength(`${m[1].replace(/\s+/g, ' ')} ${unit}`)
  const axis: Axis = /tall|high|height/i.test(m[3]) ? 'tall' : /deep/i.test(m[3]) ? 'deep' : 'wide'
  return mm && mm >= 5 ? { axis, mm } : null
}

export function scale(p: Piece, k: number): Piece {
  const s = (n: number) => Math.round(n * k * 100) / 100
  return {
    ...p, wide: Math.max(0.4, s(p.wide)), deep: Math.max(0.4, s(p.deep)), tall: Math.max(0.4, s(p.tall)),
    ...(p.round !== undefined ? { round: s(p.round) } : {}), ...(p.hollow !== undefined ? { hollow: s(p.hollow) } : {}), ...(p.sink !== undefined ? { sink: s(p.sink) } : {}),
    // On the ground "at" is millimetres, except [50, 50], which means the middle.
    ...(p.on === 'ground' ? { at: p.at.map(([a, b]) => (a === 50 && b === 50 ? [a, b] : [s(a), s(b)]) as [number, number]) } : {})
  }
}

/** The largest factor every piece can be scaled by and still be a valid piece. */
export function largestScale(pieces: Piece[]): number {
  return Math.min(...pieces.flatMap((p) => [
    LIMITS.mm / Math.max(p.wide, p.deep, p.tall),
    ...(p.round ? [LIMITS.round / p.round] : []), ...(p.hollow ? [LIMITS.hollow / p.hollow] : []), ...(p.sink ? [LIMITS.sink / Math.abs(p.sink)] : [])
  ]))
}

function scaleAll(pieces: Piece[], factor: number): Piece[] {
  if (factor > largestScale(pieces) + 1e-9) {
    throw new AgentError(`That would make the model ${Math.round(factor * 10) / 10} times bigger, and its largest pieces can't go past ${LIMITS.mm / 1000} m. Nothing was changed.`)
  }
  return pieces.map((p) => scale(p, factor))
}

/** The piece a part was made from: the same id, or the id plus one of its sub-part names. */
export function pieceOf(partId: string | null | undefined, pieces: Piece[]): Piece | undefined {
  if (!partId) return undefined
  return pieces.find((p) => p.id === partId) ?? pieces.find((p) => SUB_PARTS.some((s) => partId === `${p.id}_${s}`))
}

function madeIds(pieces: Piece[]): Set<string> {
  return new Set(pieces.flatMap((p) => {
    try { return toParts(p, pieces).map((part) => part.id) } catch { return [] }
  }))
}

/** The pieces on screen, without any whose parts the user has deleted. */
function current(doc: CadDocument): Piece[] {
  const ids = new Set(doc.parts.map((p) => p.id))
  return (doc.design ?? []).flatMap((raw) => {
    const p = pieceSchema.safeParse(raw)
    return p.success && ids.has(p.data.id) ? [p.data] : []
  })
}

/** Sub-parts of pieces still on screen that the user deleted by hand. */
function deletedSubParts(doc: CadDocument, pieces: Piece[]): Set<string> {
  const there = new Set(doc.parts.map((p) => p.id))
  return new Set([...madeIds(pieces)].filter((id) => !there.has(id)))
}

/** Leaves out the given parts, and whatever is attached to them. */
function withoutDeleted(parts: Part[], omit: Set<string>): Part[] {
  if (!omit.size) return parts
  const gone = new Set(omit)
  for (let size = -1; size !== gone.size;) {
    size = gone.size
    for (const p of parts) if (p.placement.mode === 'face' && gone.has(p.placement.target)) gone.add(p.id)
  }
  return parts.filter((p) => !gone.has(p.id))
}

/** Parts on screen that didn't come from the design. */
function added(doc: CadDocument): Part[] {
  const ids = (doc.design ?? []).map((d) => String(d.id))
  return doc.parts.filter((p) => !ids.some((d) => p.id === d || SUB_PARTS.some((s) => p.id === `${d}_${s}`)))
}

/** Parts the user has edited by hand since, which should survive the AI's next change. */
function overrides(doc: CadDocument, pieces: Piece[]): Part[] {
  const made = new Map(pieces.flatMap((p) => toParts(p, pieces)).map((p) => [p.id, p]))
  const shape = (p: Part) => JSON.stringify([p.base, p.features, p.rotate, p.color, p.placement.mode === 'at' ? null : p.placement])
  return doc.parts.filter((p) => { const m = made.get(p.id); return m && shape(m) !== shape(p) })
}
