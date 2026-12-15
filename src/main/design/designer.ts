import { z } from 'zod'
import type { CadDocument, Part } from '../../shared/schema'
import { parseLength } from '../../shared/units'
import { grammarSchema } from '../grammar'
import { chat, type ChatMessage } from '../ollama'
import type { Session } from '../session'
import { AgentError, jsonSchema, type AgentContext } from '../tools'
import { applyChange, changeSchema } from './change'
import { exampleFor, mightBeAThing, NEW_THING } from './choose'
import { EXAMPLES, type Example } from './examples'
import { pieceSchema, toParts, type Piece } from './pieces'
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
const CLOSEST_SYSTEM = `You sort requests for 3D models. Answer with JSON {"closest": ...}. Pick the model in the list whose shape and parts are most like what the user asks for. If they ask for a plain mechanical part or a simple shape, or nothing is even loosely similar, answer "none".
${EXAMPLES.map((e) => e.title).join('\n')}`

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
    if (doc.design?.length) return named && replaces(text) ? named : 'edit'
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
    const wanted = statedSize(text)
    const extras = fresh ? [] : added(before, start)
    const factor = fresh || ctx.selectedId ? null : wholeScale(text, wanted && wanted.mm / this.extent()[AXES[wanted.axis]])
    if (factor) {
      ctx.emit({ type: 'status', text: 'Building' })
      await this.show(start.map((p) => scale(p, factor)), extras, ctx)
      return { reply: `Now ${this.extent().map((n) => Math.round(n)).join(' × ')} mm.`, assumptions: [] }
    }
    if (fresh) {
      // Something to look at straight away, while the AI works out the changes.
      ctx.emit({ type: 'status', text: `Starting from ${from.title.replace(/,.*/, '')}` })
      await this.show(start, [], ctx)
    }

    const selected = fresh ? undefined : start.find((p) => ctx.selectedId === p.id || ctx.selectedId?.startsWith(`${p.id}_`))
    const messages: ChatMessage[] = [
      { role: 'system', content: DESIGN_SYSTEM },
      { role: 'user', content: `DESIGN is ${fresh ? from.title : 'the model on screen'}\n${JSON.stringify(start)}\n${selected ? `SELECTED: ${selected.id}\n` : ''}\nUser: ${text}` }
    ]
    for (let attempt = 0; attempt < 2; attempt++) {
      const content = await chat(messages, FORMAT, ctx, { temperature: attempt ? 0.5 : 0, limit: 5000 })
      ctx.signal.throwIfAborted()
      let problem: string
      const reply = parse(content)
      if (typeof reply === 'string') problem = reply
      else {
        const changed = applyChange(start, reply)
        const added = new Set(reply.add.map((p) => p.id))
        const pieces = repair(changed, (id) => added.has(id))
        const same = JSON.stringify(pieces) === JSON.stringify(start)
        if (pieces.length && (!same || fresh || (reply.size && wanted))) {
          ctx.emit({ type: 'status', text: 'Building' })
          const { left, dropped } = await this.show(pieces, fresh ? [] : [...overrides(before, start), ...extras], ctx)
          const size = fresh ? wanted : wanted && reply.size ? wanted : null
          if (size) await this.scaleTo(left, size, ctx)
          return {
            reply: reply.reply.trim() || 'Done.',
            assumptions: [
              ...(fresh && !wanted ? [`About ${Math.round(Math.max(...this.extent()))} mm overall`] : []),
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

  private extent(): [number, number, number] {
    const all = this.session.built
    return [0, 1, 2].map((k) => Math.max(...all.map((b) => b.bounds.max[k])) - Math.min(...all.map((b) => b.bounds.min[k]))) as [number, number, number]
  }

  private async scaleTo(pieces: Piece[], { axis, mm }: { axis: Axis; mm: number }, ctx: Context) {
    const factor = mm / this.extent()[AXES[axis]]
    if (Number.isFinite(factor) && Math.abs(factor - 1) > 0.002) await this.show(pieces.map((p) => scale(p, factor)), [], ctx)
  }

  /** Builds the pieces. One that can't be built is left out rather than losing the whole model. */
  private async show(pieces: Piece[], keep: Part[], ctx: Context): Promise<{ left: Piece[]; dropped: Piece[] }> {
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
          for (const part of toParts(p, left)) { parts.push(keep.find((k) => k.id === part.id) ?? part); owner.set(part.name, p) }
        } catch { bad = p; break }
      }
      if (!bad) {
        // Parts the user added themselves stay as they are.
        parts.push(...keep.filter((k) => !parts.some((p) => p.id === k.id) && !left.some((p) => p.id === k.id) && !dropped.some((p) => p.id === k.id)))
        try {
          await this.session.putDesign(parts, left)
          // Wheels and feet hang below the body they're on. Lift everything so the lowest point is on the bed.
          const low = Math.min(...this.session.built.map((b) => b.bounds.min[2]))
          if (low < -0.01) {
            parts = parts.map((p) => {
              if (p.placement.mode !== 'at') return p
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

/** "Make me a castle" replaces the house on screen; "make a door in the castle" doesn't. */
const replaces = (text: string) => !/\b(it|this|that|the|add|another|also|more)\b/i.test(text)

/** "120 mm wide", "8 inches tall". Anything else about size is up to the AI. */
export function statedSize(text: string): { axis: Axis; mm: number } | null {
  const m = text.match(/(\d+(?:[\s-]+\d+\/\d+|\/\d+|\.\d+)?)[\s-]*(mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|inch(?:es)?|in|"|ft|foot|feet)[\s-]*(wide|long|in length|tall|high|in height|deep)\b/i)
  if (!m) return null
  const unit = m[2].toLowerCase().replace(/^milli.*/, 'mm').replace(/^centi.*/, 'cm')
  const mm = parseLength(`${m[1].replace(/\s+/g, ' ')} ${unit}`)
  const axis: Axis = /tall|high|height/i.test(m[3]) ? 'tall' : /deep/i.test(m[3]) ? 'deep' : 'wide'
  return mm && mm >= 5 ? { axis, mm } : null
}

export function scale(p: Piece, k: number): Piece {
  const s = (n: number) => Math.round(n * k * 100) / 100
  const ground = p.on === 'ground' && !(p.at.length === 1 && p.at[0][0] === 50 && p.at[0][1] === 50)
  return {
    ...p, wide: Math.max(0.4, s(p.wide)), deep: Math.max(0.4, s(p.deep)), tall: Math.max(0.4, s(p.tall)),
    ...(p.round !== undefined ? { round: s(p.round) } : {}), ...(p.hollow !== undefined ? { hollow: s(p.hollow) } : {}), ...(p.sink !== undefined ? { sink: s(p.sink) } : {}),
    ...(ground ? { at: p.at.map(([a, b]) => [s(a), s(b)] as [number, number]) } : {})
  }
}

/** The pieces on screen, without any whose parts the user has deleted. */
function current(doc: CadDocument): Piece[] {
  const ids = new Set(doc.parts.map((p) => p.id))
  return (doc.design ?? []).flatMap((raw) => {
    const p = pieceSchema.safeParse(raw)
    return p.success && ids.has(p.data.id) ? [p.data] : []
  })
}

/** Parts on screen that didn't come from the design. */
function added(doc: CadDocument, pieces: Piece[]): Part[] {
  const made = new Set(pieces.flatMap((p) => toParts(p, pieces)).map((p) => p.id))
  return doc.parts.filter((p) => !made.has(p.id) && !(doc.design ?? []).some((d) => p.id === d.id || p.id.startsWith(`${d.id}_`)))
}

/** Parts the user has edited by hand since, which should survive the AI's next change. */
function overrides(doc: CadDocument, pieces: Piece[]): Part[] {
  const made = new Map(pieces.flatMap((p) => toParts(p, pieces)).map((p) => [p.id, p]))
  const shape = (p: Part) => JSON.stringify([p.base, p.features, p.rotate, p.color, p.placement.mode === 'at' ? null : p.placement])
  return doc.parts.filter((p) => { const m = made.get(p.id); return m && shape(m) !== shape(p) })
}
