import { z } from 'zod'
import { parseLength } from './units'

/**
 * The model format. The same schema validates saved files, manual edits, and the
 * AI's tool calls, so nothing can reach the geometry kernel without passing it.
 *
 * Lengths accept numbers (mm) or strings with units ("1 ft", "3/4 in") and always
 * come out as millimetres. The AI never does unit conversion itself.
 */
const length = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    const mm = parseLength(value)
    if (mm === null || Math.abs(mm) > 100_000) {
      ctx.addIssue({ code: 'custom', message: `"${value}" is not a usable length` })
      return z.NEVER
    }
    return mm
  })
const size = length.refine((mm) => mm >= 0.01, 'must be at least 0.01 mm')
const sizeOrZero = length.refine((mm) => mm >= 0, 'must not be negative')
const vec3 = z.tuple([length, length, length])
const angles = z.tuple([z.number(), z.number(), z.number()])
const zero = (): [number, number, number] => [0, 0, 0]

export const FACES = ['top', 'bottom', 'front', 'back', 'left', 'right'] as const
const face = z.enum(FACES)

export const shapeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('box'), x: size, y: size, z: size }),
  z.object({ kind: z.literal('cylinder'), d: size, h: size }),
  z.object({ kind: z.literal('cone'), d1: sizeOrZero, d2: sizeOrZero, h: size })
    .describe('d1 = bottom diameter, d2 = top diameter; one may be 0'),
  z.object({ kind: z.literal('sphere'), d: size }),
  z.object({ kind: z.literal('prism'), sides: z.int().min(3).max(64), across: size, h: size })
    .describe('Regular polygon prism. across = diameter of the inscribed circle (across flats for a hexagon)'),
  z.object({ kind: z.literal('angle'), x: size, y: size, z: size, t: size })
    .describe('L-section: a flat leg x wide on the bed and an upright leg z tall at its left edge, both t thick, running y long'),
  z.object({ kind: z.literal('channel'), x: size, y: size, z: size, t: size })
    .describe('U-section open at the top: x wide and z tall outside, walls and floor t thick, running y long'),
  z.object({ kind: z.literal('gable'), x: size, y: size, z: size, ridge: z.enum(['x', 'y']).default('x') })
    .describe('Pitched roof or tent: a triangular prism whose ridge runs along X or Y'),
  z.object({ kind: z.literal('taper'), x: size, y: size, z: size, topX: sizeOrZero, topY: sizeOrZero })
    .describe('Box whose top is a different size: hip roof, pyramid (topX = topY = 0), plinth, cab'),
  z.object({ kind: z.literal('wedge'), x: size, y: size, z: size })
    .describe('Ramp: zero height at the front rising to z at the back'),
  z.object({ kind: z.literal('dome'), d: size, h: size }).describe('Rounded cap, flat underneath'),
  z.object({ kind: z.literal('arch'), x: size, y: size, z: size })
    .describe('Upright slab seen from the front as a rectangle with a round top, like an arched door or window'),
  z.object({ kind: z.literal('extrude'), points: z.array(z.tuple([length, length])).min(3).max(400), h: size })
    .describe('Closed XY polygon extruded up by h. Do not repeat the first point'),
  z.object({ kind: z.literal('revolve'), points: z.array(z.tuple([sizeOrZero, length])).min(3).max(400) })
    .describe('Closed [radius, z] polygon revolved 360 degrees around Z. Do not repeat the first point')
])

const repeat = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('grid'),
      nx: z.int().min(1).max(50), ny: z.int().min(1).max(50),
      dx: length.default(0), dy: length.default(0)
    }).describe('nx by ny copies spaced dx, dy apart, centred on the feature position'),
    z.object({ kind: z.literal('circular'), count: z.int().min(2).max(100), circleD: sizeOrZero.default(0) })
      .describe('count copies evenly spaced around the Z axis through the part origin. circleD is the diameter of the circle they sit on, such as a bolt circle, added to the feature position')
  ])
  .refine((r) => r.kind === 'circular' || r.nx * r.ny <= 150, 'at most 150 copies')

const placedShape = {
  shape: shapeSchema,
  at: vec3.default(zero).describe("Where the shape's own origin goes, in the part's frame"),
  rotate: angles.default(zero).describe('Degrees about X, then Y, then Z, applied before "at"'),
  repeat: repeat.optional()
}

export const featureSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('add'), ...placedShape }),
  z.object({ type: z.literal('cut'), ...placedShape }),
  z.object({
    type: z.literal('hole'),
    face,
    u: length.default(0), v: length.default(0),
    d: size,
    depth: z.union([z.literal('through'), size]).default('through'),
    counterbore: z.object({ d: size, depth: size }).optional(),
    countersink: z.object({ d: size }).optional().describe('90 degree countersink; d = diameter at the surface'),
    repeat: repeat.optional()
  }).describe(
    "Round hole drilled into a face of the part's bounding box. u,v are offsets from that face's centre: " +
    'top/bottom u=X v=Y; front/back u=X v=Z; left/right u=Y v=Z. Depth is measured from the bounding box face'
  ),
  z.object({ type: z.literal('fillet'), radius: size, edges: z.enum(['all', 'vertical', 'top', 'bottom']) }),
  z.object({ type: z.literal('chamfer'), size, edges: z.enum(['all', 'vertical', 'top', 'bottom']) }),
  z.object({ type: z.literal('shell'), thickness: size, open: face })
    .describe('Hollow the part, leaving walls of this thickness and removing the flat face "open"')
])

const align = z.enum(['min', 'center', 'max']).default('center')

export const simplePlacementSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('at'), position: vec3, also: z.array(vec3).max(100).optional().describe('More copies at these positions') }),
  z.object({
    mode: z.literal('against'),
    target: z.string(),
    side: face,
    alignX: align, alignY: align, alignZ: align,
    offset: vec3.default(zero)
  }).describe(
    'Touching the given side of another part ("on top of" = top). It follows the target when that changes. ' +
    'Alignment on the touching axis is ignored'
  )
])

const percent = z.number().min(-100).max(200)
const facePlacement = z.object({
  mode: z.literal('face'),
  target: z.string(),
  sides: z.array(face).min(1).max(6),
  at: z.array(z.tuple([percent, percent])).min(1).max(100).default(() => [[50, 50] as [number, number]]),
  sink: length.default(0)
}).describe(
  'Attached to one or more sides of another part, once per side, per "at" and per copy of the target. ' +
  'The part is modelled facing front and turned to suit the side. "at" is [across, up] in percent, seen facing that side: ' +
  '0 = flush with the left/bottom edge, 50 = centred, 100 = flush with the right/top edge. On top and bottom, "up" runs front to back. ' +
  'It settles onto sloped and round surfaces; sink pushes it in further'
)

export const partSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/, 'use letters, digits, _ or -, at most 40 characters'),
  name: z.string().min(1).max(80),
  base: shapeSchema,
  features: z.array(featureSchema).max(100).default(() => []).describe('Applied in order to the base'),
  rotate: angles.default(zero).describe('Rotates the finished part; degrees about X, then Y, then Z'),
  placement: z.discriminatedUnion('mode', [...simplePlacementSchema.options, facePlacement])
    .default(() => ({ mode: 'at' as const, position: zero() })),
  cut: z.boolean().default(false).describe('Removes this shape from the part it is attached to instead of adding it. Only with "face" placement'),
  color: z.string().regex(/^#[0-9a-f]{6}$/).optional()
})

export const documentSchema = z.object({
  format: z.literal('ai-cad'),
  version: z.literal(1),
  parts: z.array(partSchema).max(300),
  /** How a detailed model was described, so it can be changed the same way. See main/design/pieces.ts. */
  design: z.array(z.record(z.string(), z.unknown())).max(300).optional()
})

export type Vec3 = [number, number, number]
export type Face = (typeof FACES)[number]
export type Shape = z.output<typeof shapeSchema>
export type Feature = z.output<typeof featureSchema>
export type Part = z.output<typeof partSchema>
export type CadDocument = z.output<typeof documentSchema>

export const emptyDocument = (): CadDocument => ({ format: 'ai-cad', version: 1, parts: [] })
