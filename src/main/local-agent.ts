import { z } from 'zod'
import type { Session } from './session'
import { floatingParts } from '../shared/printability'
import { parseLength } from '../shared/units'
import { missingAmount, pickOption, type Question } from '../shared/vague'
import { partLabels, unclearPart } from '../shared/which'
import { AgentError, assumptionsSchema, jsonSchema, measure, partsSchema, type AgentContext } from './tools'

/** Ollama on this computer. Nothing leaves the machine. */
const ollamaUrl = () => process.env.AICAD_OLLAMA_URL ?? 'http://127.0.0.1:11434'
const MAX_ATTEMPTS = 3
const CONTEXT_TOKENS = 16_384
const KEEP_LOADED_SECONDS = 30 * 60
const MODEL_HEADING = 'MODEL (lengths in mm)\n'

/**
 * Small models do far better filling in one form than running a tool loop, so a
 * whole request is one JSON object. "plan" comes first so the model works out the
 * sizes before it has to commit to them.
 */
const replySchema = z.object({
  plan: z.string(),
  question: z.string().optional(),
  options: z.array(z.string()).optional(),
  parts: partsSchema,
  delete: z.array(z.string()).default(() => []),
  assumptions: assumptionsSchema,
  reply: z.string()
})

const NOT_LENGTHS = ['rotate', 'sides', 'count', 'nx', 'ny']
function bareLengths(node: unknown): number[] {
  if (typeof node === 'number') return [node]
  if (!node || typeof node !== 'object') return []
  return Object.entries(node).flatMap(([k, v]) => (NOT_LENGTHS.includes(k) ? [] : bareLengths(v)))
}

const IMPERIAL = /(\d+[\s-]+\d+\/\d+|\d+\/\d+|\d*\.?\d+)[\s-]*(inches|inch|in\b|feet|foot|ft\b|["'″′”’])/gi

/** The model converts "2 ft" to 609 by itself. Put back the exact value, unless the user really said 609. */
export function restoreExact<T>(text: string, node: T, current: unknown): T {
  const exact = [...text.matchAll(IMPERIAL)].map((m) => parseLength(`${m[1].replace(/\s+/g, ' ')} ${m[2]}`)).filter((n) => n !== null)
  const keep = new Set([...bareLengths(current), ...[...text.matchAll(/\d*\.?\d+/g)].map((m) => Number(m[0]))])
  const fix = (value: unknown, key = ''): unknown => {
    if (typeof value === 'number') {
      if (NOT_LENGTHS.includes(key) || keep.has(value)) return value
      const match = exact.find((e) => e >= 5 && Math.abs(e - Math.abs(value)) <= Math.min(0.65, e * 0.02))
      return match === undefined ? value : Math.sign(value) * match
    }
    if (Array.isArray(value)) return value.map((v) => fix(v, key))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fix(v, k)]))
    return value
  }
  return fix(node) as T
}

/**
 * The user says "3/4 inch" and the model writes 0.75, which would be read as mm.
 * Returns such a number, ignoring ones the model already contained.
 */
export function droppedUnit(text: string, parts: unknown, current: unknown): number | undefined {
  const stated = [...text.matchAll(/(\d+[\s-]+\d+\/\d+|\d+\/\d+|\d*\.?\d+)[\s-]*(?:inches|inch|in|feet|foot|ft)\b|(\d+[\s-]+\d+\/\d+|\d+\/\d+|\d*\.?\d+)\s*["'″′”’]/gi)]
    .map((m) => parseLength((m[1] ?? m[2]).replace(/\s+/g, ' ')))
  const known = new Set(bareLengths(current))
  return bareLengths(parts).find((n) => n !== 0 && !known.has(n) && stated.some((s) => s !== null && Math.abs(s - Math.abs(n)) < 1e-3))
}

/** Ollama turns the schema into a grammar. Keep the structure; drop limits that bloat it (zod still enforces them). */
function grammarSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(grammarSchema)
  if (!node || typeof node !== 'object') return node
  // Ollama has no tuples. All of ours hold one type, so "exactly n items" means the same.
  if ('prefixItems' in node) {
    const items = node.prefixItems as unknown[]
    return { type: 'array', items: grammarSchema(items[0]), minItems: items.length, maxItems: items.length }
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node)) {
    if (['default', 'description', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum'].includes(k)) continue
    if ((k === 'maxItems' || k === 'minItems') && (v as number) > 4) continue
    out[k === 'oneOf' ? 'anyOf' : k] = grammarSchema(v)
  }
  return out
}
const makeFormat = (schema: z.ZodType) => ({
  ...(grammarSchema(jsonSchema(schema)) as object),
  required: ['plan', 'parts', 'delete', 'assumptions', 'reply']
})
const FORMAT = makeFormat(replySchema)
/** Used when it may not ask: the fields don't exist, so it can't. */
const FORMAT_NO_QUESTIONS = makeFormat(replySchema.omit({ question: true, options: true }))
/** After this many questions about one request it has to build something. */
const MAX_QUESTIONS = 2

/**
 * Must stay under about 2,000 tokens. Ollama saves a point to resume from right after the
 * instructions only while they fit its first 2,048-token block. Past that it silently
 * re-reads all of them for every request, which takes 10 seconds. tests/local-agent.test.ts checks.
 */
export const SYSTEM = `You turn requests into parts for a 3D-printing CAD app. Answer with one JSON object:
{"plan": short working-out of the shapes and sizes, "parts": [parts to create or replace], "delete": [ids to remove], "assumptions": [values you chose yourself], "reply": one short sentence to the user}
Write the JSON on one line, with no line breaks or spaces between items.

PART: {"id": "short_name", "name": "Short name", "base": SHAPE, "features": [FEATURE...], "rotate": [x,y,z degrees], "placement": PLACEMENT}

LENGTHS: a number is millimetres. For other units write a string with the user's unit, like "3 ft" or "5/8 in". Never convert units yourself.
AXES: X = left to right (width), Y = front to back (depth), Z = up (height). z = 0 is the print bed.

SHAPE (centred on X and Y, sitting on z = 0):
{"kind":"box","x":W,"y":D,"z":H}
{"kind":"cylinder","d":DIAMETER,"h":H}
{"kind":"cone","d1":BOTTOM_DIAMETER,"d2":TOP_DIAMETER,"h":H}
{"kind":"sphere","d":DIAMETER}
{"kind":"prism","sides":6,"across":ACROSS_FLATS,"h":H}
{"kind":"angle","x":FLAT_LEG,"z":UPRIGHT_LEG,"y":WIDTH,"t":THICKNESS}   L bracket: the two legs are x and z; y is the length or width of the bracket along the bend
{"kind":"channel","x":W,"y":LENGTH,"z":H,"t":THICKNESS}   U-section, open at the top
{"kind":"extrude","points":[[x,y],...],"h":H}   an outline drawn on the bed and pulled up by H
{"kind":"revolve","points":[[radius,z],...]}   an outline spun around Z

CHOOSING THE BASE
- Square, rectangular, flat or blocky things (block, plate, bar, post, open box, tray, bin): box.
- Round things (rod, disc, wheel, knob, cup): cylinder. A ring, washer or tube is a cylinder with a through hole.
- To hollow out a container add a shell feature; it keeps the floor.
- L bracket or angle: angle. U shape with two walls and open ends: channel. Hexagon or other regular polygon: prism.
- Other profiles that stay the same along the length (T, wedge, rail): extrude one outline. List the corners in order around the edge.
- Leave "rotate" out unless the part has to be tilted or laid over.

FEATURE (applied in order to one part):
{"type":"hole","face":"top","u":X_OFFSET,"v":Y_OFFSET,"d":DIAMETER,"depth":"through"}   u and v are measured from the centre of the face, so on a face 60 wide the edges are at u = -30 and 30 and holes must stay inside them; depth may be a length; optional "countersink":{"d":D} or "counterbore":{"d":D,"depth":L}
{"type":"shell","thickness":T,"open":"top"}   hollows the part into an open container with walls T
{"type":"fillet","radius":R,"edges":"all"|"vertical"|"top"|"bottom"}   rounded edges
{"type":"chamfer","size":S,"edges":"all"|"vertical"|"top"|"bottom"}   bevelled edges
{"type":"add","shape":SHAPE,"at":[x,y,z],"rotate":[0,0,0]}   joins another shape on
{"type":"cut","shape":SHAPE,"at":[x,y,z],"rotate":[0,0,0]}   removes a shape
hole, add and cut may have "repeat": {"kind":"grid","nx":2,"ny":2,"dx":SPACING_X,"dy":SPACING_Y} (centred; leave u and v at 0) or {"kind":"circular","count":N,"circleD":DIAMETER} (spaced around a circle of that diameter; leave u and v at 0). Use one feature with repeat, not many features.

PLACEMENT:
{"mode":"at","position":[x,y,z]}
{"mode":"against","target":"other_id","side":"top"|"bottom"|"left"|"right"|"front"|"back"}   touching that side of another part. Optional "offset":[x,y,z], "alignX"/"alignY"/"alignZ": "min"|"center"|"max"

RULES
- Separate objects are separate parts. "A on top of B" is two parts: A placed against B, side "top".
- "W by D" gives x then y. If the user leaves out a size such as thickness, choose a sensible one and list it in assumptions. Do not list sizes the user gave.
- To change a part, send it again in full with the same id, copying everything from MODEL except the requested change. Only send parts that change.
- "it" or "this" means the SELECTED part.
- A hole from front to back uses face "front"; from side to side uses "left"; downwards uses "top".
- Order: fillets and chamfers on outer edges first, then shell, then holes. Screw clearance holes: M3 = 3.4, M4 = 4.5, M5 = 5.5.
- To remove a whole part use "delete". If nothing should change, leave parts and delete empty and answer in reply.
- Ask only when a guess would probably be wrong: a new object with no size at all, a change with no amount ("make it bigger", "longer", "thinner"), or an unclear target. Then put "question" and 2 to 4 short "options" after the plan and leave parts empty. If any size was given, do not ask; choose the rest.
- You cannot make screw threads, text or sculpted shapes. Say so in reply.

EXAMPLES
User: a 3 inch by 5 inch plate with a 10 mm peg standing on it
{"plan":"Plate x 3 in, y 5 in, thickness not given: 1/4 in. Peg is a cylinder 10 mm across, height not given: 30 mm, on top of the plate.","parts":[{"id":"plate","name":"Plate","base":{"kind":"box","x":"3 in","y":"5 in","z":"1/4 in"},"features":[],"placement":{"mode":"at","position":[0,0,0]}},{"id":"peg","name":"Peg","base":{"kind":"cylinder","d":10,"h":30},"features":[],"placement":{"mode":"against","target":"plate","side":"top"}}],"delete":[],"assumptions":["Plate 1/4 in thick","Peg 30 mm tall"],"reply":"Here's the plate with a peg in the middle."}

User: a 25 mm wheel, 8 thick, 5 mm axle hole, and 4 lightening holes
{"plan":"Round, so a cylinder 25 across, 8 high. Axle hole 5 in the centre. 4 holes of 4 mm on a 16 mm circle.","parts":[{"id":"wheel","name":"Wheel","base":{"kind":"cylinder","d":25,"h":8},"features":[{"type":"hole","face":"top","u":0,"v":0,"d":5,"depth":"through"},{"type":"hole","face":"top","u":0,"v":0,"d":4,"depth":"through","repeat":{"kind":"circular","count":4,"circleD":16}}],"placement":{"mode":"at","position":[0,0,0]}}],"delete":[],"assumptions":["4 mm holes on a 16 mm circle"],"reply":"Here's the wheel."}

User: make a wheel
{"plan":"No size given, so ask.","question":"How big should it be?","options":["30 mm across","60 mm across"],"parts":[],"delete":[],"assumptions":[],"reply":""}

User: a flat T shape, 50 by 30 with 10 wide arms, 15 thick
{"plan":"T outline on the bed, 50 by 30 with 10 wide arms, pulled up 15.","parts":[{"id":"t_block","name":"T block","base":{"kind":"extrude","points":[[-5,0],[5,0],[5,20],[25,20],[25,30],[-25,30],[-25,20],[-5,20]],"h":15},"features":[],"placement":{"mode":"at","position":[0,0,0]}}],"delete":[],"assumptions":[],"reply":"Here's the T shape."}`

/** Matches the button in the window, and what people say instead of pressing it. */
const YOU_DECIDE = /^\s*(you (decide|choose|pick)|whatever|anything|surprise me|i don'?t (care|mind|know))\b/i

interface Outcome { reply: string; assumptions: string[]; question?: string; options: string[] }
interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export class LocalAgent {
  /** Only the words: the current model is resent each time, so old JSON would just fill the context. */
  private recent: { user: string; reply: string }[] = []
  /** A request we've asked about and not yet built. */
  private open: { request: string; asked: number; options: string[] } | null = null

  private prepared: { model: string; at: number } | null = null
  private preparing: { model: string; done: Promise<void> } | null = null

  constructor(private session: Session) {}

  /**
   * Have Ollama load the model and read the instructions now, which takes about 20 seconds
   * from cold, so a request only has to read what's new. Safe to call often.
   */
  prepare(model: string): Promise<void> {
    if (this.session.busy) return Promise.resolve()
    if (this.preparing?.model === model) return this.preparing.done
    if (this.prepared?.model === model && Date.now() - this.prepared.at < 60_000) return Promise.resolve()
    const done = this.readInstructions(model).then(
      () => { this.prepared = { model, at: Date.now() } },
      () => {} // Only a head start. If Ollama has a problem, the real request will explain it.
    ).finally(() => { this.preparing = null })
    this.preparing = { model, done }
    return done
  }

  private async readInstructions(model: string) {
    const system: ChatMessage = { role: 'system', content: SYSTEM }
    // Both steps matter. Ollama can only resume from points where an earlier request ended or
    // branched off, and the second one creates that point right after the instructions.
    for (const messages of [[system], [system, { role: 'user', content: MODEL_HEADING }]]) {
      const response = await request('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          model, messages, stream: false, think: false, keep_alive: KEEP_LOADED_SECONDS,
          options: { num_ctx: CONTEXT_TOKENS, num_predict: 1 }
        })
      })
      await response.arrayBuffer()
    }
  }

  reset() {
    this.recent = []
    this.open = null
  }

  async run(text: string, ctx: AgentContext & { model: string }): Promise<void> {
    // An answer only makes sense together with the request it's about.
    const request = this.open ? `${this.open.request}\nThey answered: ${pickOption(text, this.open.options)}` : text
    const asked = this.open?.asked ?? 0
    const mayAsk = ctx.askQuestions && asked < MAX_QUESTIONS && !YOU_DECIDE.test(text)
    const question = mayAsk ? this.obviousQuestion(request, asked, ctx) : null
    if (question) {
      ctx.emit({ type: 'question', ...question })
      this.open = { request: `${request}\nYou asked: ${question.text}`, asked: asked + 1, options: question.options }
      return
    }
    const outcome = await this.session.transaction(() => this.attempt(request, mayAsk, ctx))
    if (outcome.question) {
      this.open = { request: `${request}\nYou asked: ${outcome.question}`, asked: asked + 1, options: outcome.options }
    } else {
      this.open = null
      this.recent = [...this.recent, { user: request, reply: outcome.reply }].slice(-4)
    }
  }

  /** Questions that don't need the AI to think of them, so they come back instantly. */
  private obviousQuestion(request: string, asked: number, ctx: AgentContext): Question | null {
    const { parts } = this.session.doc
    if (!parts.length) return null
    if (!asked) {
      const candidates = unclearPart(request, parts, ctx.selectedId)
      if (candidates.length) return { text: 'Which one do you mean?', options: partLabels(candidates).slice(0, 8) }
      return missingAmount(request, ctx.unit)
    }
    // "Make the post taller" can need both: which one, then how much.
    const [original, ...rest] = request.split('\n')
    return rest[0] === 'You asked: Which one do you mean?' && asked === 1 ? missingAmount(original, ctx.unit) : null
  }

  private async attempt(text: string, mayAsk: boolean, ctx: AgentContext & { model: string }): Promise<Outcome> {
    const selected = this.session.doc.parts.find((p) => p.id === ctx.selectedId)
    const earlier = this.recent.map((r) => `User: ${r.user}\nYou: ${r.reply}`).join('\n')
    const measured = measure(this.session, ctx.bed).parts.map(({ id, size_mm, min, max }) => ({ id, size_mm, min, max }))
    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content:
          `${MODEL_HEADING}${JSON.stringify(this.session.doc.parts)}\n` +
          (measured.length ? `MEASURED\n${JSON.stringify(measured)}\n` : '') +
          (earlier ? `EARLIER\n${earlier}\n` : '') +
          `SELECTED: ${selected?.id ?? 'none'}\n\nUser: ${text}` +
          (mayAsk ? '' : '\n(Do not ask anything. Choose sensible values for whatever is missing and build it.)')
      }
    ]

    if (this.preparing?.model === ctx.model) {
      // It's reading the same instructions this request needs, so let it finish.
      ctx.emit({ type: 'status', text: 'Getting the AI ready' })
      await Promise.race([this.preparing.done, new Promise((r) => ctx.signal.addEventListener('abort', r, { once: true }))])
      ctx.signal.throwIfAborted()
    }
    this.prepared = null

    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      ctx.emit({ type: 'status', text: i === 0 ? 'Thinking' : 'That didn’t build, trying again' })
      // Reasoning first is several times slower but more careful, so save it for when quick answers fail.
      const content = await this.chat(messages, mayAsk ? FORMAT : FORMAT_NO_QUESTIONS, ctx, i, i === MAX_ATTEMPTS - 1)
      const problem = await this.apply(content, text, mayAsk, ctx)
      if (typeof problem !== 'string') {
        if (problem.question) {
          ctx.emit({ type: 'question', text: problem.question, options: problem.options })
          return problem
        }
        ctx.emit({ type: 'text', text: problem.reply })
        if (problem.assumptions.length) ctx.emit({ type: 'assumptions', items: problem.assumptions })
        return problem
      }
      messages.push(
        { role: 'assistant', content },
        { role: 'user', content: `That failed and nothing was changed:\n${problem}\nFix it and send the complete JSON again. Keep every size the user gave; change only what you chose or misread.` }
      )
    }
    throw new AgentError("I couldn't get that to build, so nothing was changed. Try describing it in smaller steps, or with more exact sizes.")
  }

  /** Returns the accepted reply, or a description of what was wrong with it. */
  private async apply(content: string, text: string, mayAsk: boolean, ctx: AgentContext): Promise<string | Outcome> {
    let json: unknown
    try {
      json = JSON.parse(content)
    } catch {
      return 'The JSON was incomplete.'
    }
    const raw = json as { parts?: unknown }
    if (raw && typeof raw === 'object') raw.parts = restoreExact(text, raw.parts, this.session.doc.parts)
    const parsed = replySchema.safeParse(json)
    if (!parsed.success) return z.prettifyError(parsed.error)
    const { parts, assumptions, reply } = parsed.data
    const question = parsed.data.question?.trim()
    if (mayAsk && question && !parts.length) {
      const options = [...new Set((parsed.data.options ?? []).map((o) => o.trim()))].filter((o) => o && o.length <= 60 && !YOU_DECIDE.test(o) && !/\b(custom|other|specify)\b/i.test(o))
      return { question, options: options.slice(0, 4), reply: '', assumptions: [] }
    }
    const dropped = droppedUnit(text, (json as { parts: unknown }).parts, this.session.doc.parts)
    if (dropped !== undefined) {
      return `You wrote ${dropped} without a unit, which means ${dropped} mm, but the user gave that size in inches or feet. Write it as text with the unit, like "${Math.abs(dropped)} in".`
    }
    const remove = [...new Set(parsed.data.delete)].filter((id) => !parts.some((p) => p.id === id))
    ctx.signal.throwIfAborted()
    const missing = remove.find((id) => !this.session.doc.parts.some((p) => p.id === id))
    if (missing) return `There is no part "${missing}" to delete.`
    // Small models sometimes give up, send the part back as it was, and report success.
    const unchanged = (p: (typeof parts)[number]) =>
      JSON.stringify(p) === JSON.stringify(this.session.doc.parts.find((q) => q.id === p.id))
    if (parts.length && !remove.length && parts.every(unchanged)) {
      return 'The parts you sent are identical to MODEL, so the request was not carried out.'
    }
    const before = this.session.doc
    const alreadyFloating = new Set(floatingParts(this.session.built).map((b) => b.id))
    try {
      if (parts.length) {
        ctx.emit({ type: 'status', text: 'Building' })
        await this.session.putParts(parts, false)
      }
      const floating = floatingParts(this.session.built).find((b) => parts.some((p) => p.id === b.id) && !alreadyFloating.has(b.id))
      if (floating && !/\b(float\w*|above|gap|apart|raise\w*|lift\w*|up)\b/i.test(text)) {
        await this.session.restore(before)
        return `"${floating.id}" floats in the air, ${floating.bounds.min[2]} mm above the bed and touching nothing. Place it "against" the part it rests on (side "top"), or at z = 0.`
      }
      if (remove.length) await this.session.deleteParts(remove, false)
    } catch (e) {
      return e instanceof Error ? e.message : String(e)
    }
    return { reply: reply.trim() || 'Done.', assumptions, options: [] }
  }

  private async chat(messages: ChatMessage[], format: object, ctx: AgentContext & { model: string }, attempt: number, careful: boolean): Promise<string> {
    const think = careful && (await canThink(ctx.model))
    const response = await request('/api/chat', {
      method: 'POST',
      signal: ctx.signal,
      body: JSON.stringify({
        model: ctx.model, messages, format, stream: true, think, keep_alive: KEEP_LOADED_SECONDS,
        // A little randomness on retries stops it repeating the same mistake.
        options: { temperature: attempt ? 0.4 : 0, num_ctx: CONTEXT_TOKENS, num_predict: 4096 }
      })
    })
    let buffer = ''
    let content = ''
    let finished = false
    const decoder = new TextDecoder()
    const read = (line: string) => {
      if (!line.trim()) return
      const chunk = JSON.parse(line) as { message?: { content?: string }; error?: string; done?: boolean }
      if (chunk.error) throw new AgentError(`Ollama stopped: ${chunk.error}`)
      if (!content && chunk.message?.content) ctx.emit({ type: 'status', text: 'Designing' })
      content += chunk.message?.content ?? ''
      finished ||= Boolean(chunk.done)
    }
    for await (const bytes of response.body!) {
      // Constrained models can get stuck writing blanks forever. Leaving the loop also stops Ollama.
      if (/\s{80}$/.test(content)) return content
      buffer += decoder.decode(bytes, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop()!
      lines.forEach(read)
    }
    read(buffer)
    if (!finished) throw new AgentError('Ollama stopped before finishing. Try again.')
    return content
  }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response
  try {
    response = await fetch(ollamaUrl() + path, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new AgentError("Ollama isn't running. Open the Ollama app, then try again.")
  }
  if (response.ok) return response
  const detail = await response.json().then((b: { error?: string }) => b.error, () => undefined)
  if (response.status === 404) throw new AgentError("That model isn't installed in Ollama. Choose another in Settings.", true)
  throw new AgentError(`Ollama had a problem: ${detail ?? response.status}`)
}

async function canThink(model: string): Promise<boolean> {
  const response = await request('/api/show', { method: 'POST', body: JSON.stringify({ model }) })
  return ((await response.json()) as { capabilities?: string[] }).capabilities?.includes('thinking') ?? false
}

/** Installed chat models, or null when Ollama can't be reached. */
export async function listModels(): Promise<string[] | null> {
  try {
    const response = await request('/api/tags', { signal: AbortSignal.timeout(3000) })
    const { models } = (await response.json()) as { models: { name: string; capabilities?: string[] }[] }
    return models.filter((m) => !m.capabilities || m.capabilities.includes('completion')).map((m) => m.name).sort()
  } catch {
    return null
  }
}
