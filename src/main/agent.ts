import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { Session } from './session'
import { AgentError, assumptionsSchema, jsonSchema, measure, partsSchema, type AgentContext } from './tools'

const MODEL = 'claude-opus-5-5'
const MAX_STEPS = 12
/** Start a fresh conversation past this size. The model itself is resent every turn, so little is lost. */
const MAX_CONTEXT_TOKENS = 120_000

const putPartsInput = z.object({ parts: partsSchema.min(1), assumptions: assumptionsSchema })
const deletePartsInput = z.object({ ids: z.array(z.string()).min(1) })

const toolSchema = (schema: z.ZodType) => jsonSchema(schema) as Anthropic.Beta.BetaTool.InputSchema

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'put_parts',
    description:
      'Create parts, or replace existing parts that have the same id. Send each part complete, including features you are not changing. ' +
      'All parts in one call are applied together or not at all. Returns the measured result, or the reason it could not be built.',
    input_schema: toolSchema(putPartsInput)
  },
  {
    name: 'delete_parts',
    description: 'Delete parts by id. Parts resting on a deleted part stay where they are.',
    input_schema: toolSchema(deletePartsInput)
  }
]

const SYSTEM = `You are the modelling engine inside a desktop CAD app for people who design 3D-printed parts. The user describes what they want, often by voice and often loosely, and you build it with the tools. They see the 3D model update as you work.

Coordinates: Z is up and the print bed is z = 0. X is left to right, Y is front to back (front is -Y). A part's own frame has its base shape centred on X and Y and sitting on z = 0; extrude and revolve outlines keep the coordinates you give them. Only the base and "add"/"cut" shapes use that frame, so a cut meant to pass through a surface should extend about 1 mm past it.

Lengths: write them in the units the user used, as strings such as "1 ft" or "3/4 in". The app converts them exactly. Bare numbers are millimetres.

Building:
- Separate physical objects are separate parts. Details of one object are features of one part.
- When one part sits on, beside or under another, use an "against" placement instead of working out coordinates, so it stays in contact when sizes change.
- Features run in order. Round outer edges before drilling holes, so that only the intended edges are rounded.
- To change a part, resend it with its current definition from <model> and only the requested differences. The user may have edited or undone things since your last turn; <model> is always current.
- "This" or "it" usually means the selected part, when there is one.

Missing details: people rarely give every dimension. "A 1 foot by 2 foot bar" has no thickness. Choose a sensible value, build it, and list what you chose in "assumptions". Ask a question instead of building only when the plausible readings would give completely different objects.

Printing: these parts are usually made on FDM printers. Unless told otherwise use walls of at least 1.2 mm, 0.2 mm clearance per side for parts that slide together, and clearance holes of 3.4 mm for M3, 4.5 mm for M4 and 5.5 mm for M5. Mention printing problems that tool results report, but build the size the user asked for.

If a tool call fails, read the reason, fix it and try again. If the request needs something these tools can't make, such as screw threads, text or freeform surfaces, say so and offer the closest thing you can build.

Replies: one or two short plain sentences with no Markdown, like a colleague at the next desk. The app already displays the assumptions and dimensions, so don't repeat them.`

export class Agent {
  private history: Anthropic.Beta.BetaMessageParam[] = []
  private contextTokens = 0

  constructor(private session: Session) {}

  reset() {
    this.history = []
    this.contextTokens = 0
  }

  async run(text: string, ctx: AgentContext & { apiKey: string }): Promise<void> {
    if (this.contextTokens > MAX_CONTEXT_TOKENS) this.reset()
    const start = this.history
    const client = new Anthropic({ apiKey: ctx.apiKey })
    try {
      await this.session.transaction(() => this.loop(client, text, ctx))
    } catch (e) {
      // The model was rolled back, so forget the failed turn too.
      this.history = start
      throw e
    }
  }

  private async loop(client: Anthropic, text: string, ctx: AgentContext) {
    const selected = this.session.doc.parts.find((p) => p.id === ctx.selectedId)
    const context =
      `<model>${JSON.stringify(this.session.doc.parts)}</model>\n` +
      `<measured>${JSON.stringify(measure(this.session, ctx.bed))}</measured>\n` +
      `<selected>${selected ? selected.id : 'none'}</selected>\n` +
      `<questions>${ctx.askQuestions ? 'allowed' : 'not allowed: choose sensible values instead of asking'}</questions>\n` +
      `<display_unit>${ctx.unit}</display_unit>\n` +
      `<print_volume_mm>${ctx.bed.join(' x ')}</print_volume_mm>`
    this.push({ role: 'user', content: [{ type: 'text', text: context }, { type: 'text', text }] })

    for (let step = 0; step < MAX_STEPS; step++) {
      ctx.emit({ type: 'status', text: step === 0 ? 'Thinking' : 'Checking the result' })
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 32_000,
          output_config: { effort: 'medium' },
          cache_control: { type: 'ephemeral' },
          // If a safety classifier misfires, retry on Anthropic's recommended model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: SYSTEM,
          tools: TOOLS,
          messages: this.history
        },
        { signal: ctx.signal }
      )
      stream.on('text', (delta) => ctx.emit({ type: 'text', text: delta }))
      const message = await stream.finalMessage()
      const u = message.usage
      this.contextTokens =
        u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + u.output_tokens

      if (message.stop_reason === 'refusal') throw new AgentError("The AI declined that request, so nothing was changed.")
      if (message.stop_reason === 'max_tokens') {
        throw new AgentError('That was too much to build in one go, so nothing was changed. Try describing it in smaller steps.')
      }
      this.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] })

      const calls = message.content.filter((b) => b.type === 'tool_use')
      if (!calls.length) return
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const call of calls) {
        ctx.signal.throwIfAborted()
        ctx.emit({ type: 'status', text: 'Building' })
        results.push({ type: 'tool_result', tool_use_id: call.id, ...(await this.execute(call.name, call.input, ctx)) })
      }
      this.push({ role: 'user', content: results })
    }
    throw new AgentError("I couldn't get that to build after several tries, so nothing was changed. Try describing it differently.")
  }

  /** History is append-only: the API rejects conversations whose earlier turns were edited. */
  private push(message: Anthropic.Beta.BetaMessageParam) {
    this.history = [...this.history, message]
  }

  private async execute(name: string, input: unknown, ctx: AgentContext): Promise<{ content: string; is_error?: boolean }> {
    try {
      if (name === 'put_parts') {
        const parsed = putPartsInput.safeParse(input)
        if (!parsed.success) return { content: `Invalid input:\n${z.prettifyError(parsed.error)}`, is_error: true }
        await this.session.putParts(parsed.data.parts, false)
        if (parsed.data.assumptions.length) ctx.emit({ type: 'assumptions', items: parsed.data.assumptions })
      } else if (name === 'delete_parts') {
        const parsed = deletePartsInput.safeParse(input)
        if (!parsed.success) return { content: `Invalid input:\n${z.prettifyError(parsed.error)}`, is_error: true }
        await this.session.deleteParts(parsed.data.ids, false)
      } else {
        return { content: `Unknown tool ${name}`, is_error: true }
      }
      return { content: JSON.stringify(measure(this.session, ctx.bed)) }
    } catch (e) {
      return { content: `${e instanceof Error ? e.message : String(e)} The model was not changed.`, is_error: true }
    }
  }
}

export function explainError(e: unknown): { error: string; openSettings?: boolean } {
  if (e instanceof Anthropic.AuthenticationError) return { error: "Anthropic didn't accept your API key. Check it in Settings.", openSettings: true }
  if (e instanceof Anthropic.PermissionDeniedError) return { error: "Your API key doesn't have access to this model." }
  if (e instanceof Anthropic.RateLimitError) return { error: 'Your Anthropic account is sending requests too quickly. Wait a moment and try again.' }
  if (e instanceof Anthropic.APIConnectionError) return { error: "Couldn't reach Anthropic. Check your internet connection." }
  if (e instanceof Anthropic.BadRequestError) return { error: `Anthropic rejected the request: ${e.message}` }
  if (e instanceof Anthropic.APIError) return { error: `Anthropic had a problem (${e.status ?? 'connection'}). Try again shortly.` }
  if (e instanceof AgentError) return { error: e.message, openSettings: e.openSettings }
  return { error: e instanceof Error ? e.message : String(e) }
}
