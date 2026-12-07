import { z } from 'zod'
import { printWarnings, sizeOf } from '../shared/printability'
import { partSchema, type Vec3 } from '../shared/schema'
import type { ChatEvent } from '../shared/types'
import type { Unit } from '../shared/units'
import type { Session } from './session'

/** What both AI backends (Claude and Ollama) share. */
export interface AgentContext {
  bed: Vec3
  unit: Unit
  selectedId: string | null
  askQuestions: boolean
  signal: AbortSignal
  emit: (event: ChatEvent) => void
}

/** An error whose message is written for the user. */
export class AgentError extends Error {
  constructor(message: string, readonly openSettings = false) {
    super(message)
  }
}

export const assumptionsSchema = z.array(z.string()).default(() => [])
  .describe('Each dimension or choice the user did not specify, in a few words: "25 mm thick", "centred on the plate"')
export const partsSchema = z.array(partSchema).max(50)

export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>
  return rest
}

export function measure(session: Session, bed: Vec3) {
  const { doc, built } = session
  return {
    parts: built.map((b) => ({
      id: b.id, size_mm: sizeOf(b), min: b.bounds.min, max: b.bounds.max, volume_cm3: Math.round(b.volume) / 1000
    })),
    warnings: printWarnings(doc, built, bed).map((w) => w.message)
  }
}
