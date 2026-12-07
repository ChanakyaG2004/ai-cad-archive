// Does the geometry engine's memory level off over a long session, or keep growing until it crashes?
//   SOAK=400 npx vitest run tests/soak.test.ts
// Builds a detailed model again and again at a slightly different size, so nothing comes from the caches,
// and reports the engine's WebAssembly memory as it goes. Garbage collection is left to run as it would in the app.
import { appendFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { scale } from '../src/main/design/designer'
import { EXAMPLES } from '../src/main/design/examples'
import { pieceSchema, toParts } from '../src/main/design/pieces'
import { build } from '../src/main/kernel/build'

const builds = Number(process.env.SOAK ?? 0)
const log = (text: string) => appendFileSync(process.env.SOAK_LOG ?? '/dev/stdout', text + '\n')

it.skipIf(!builds)('memory levels off over many builds', { timeout: 3_600_000 }, async () => {
  const car = EXAMPLES.find((e) => e.words[0] === 'car')!.pieces.map((p) => pieceSchema.parse(p))
  // Includes the engine's WebAssembly memory, and also short-lived mesh data, so single samples jump around;
  // the process total is the steadier sign. Over 600 builds neither grew (December 2026).
  const mb = () => Math.round(process.memoryUsage().arrayBuffers / 1e6)
  const samples: { build: number; mb: number; rss: number }[] = []
  const started = Date.now()
  for (let i = 0; i <= builds; i++) {
    const pieces = car.map((p) => scale(p, 1 + i / 1000))
    await build({ format: 'ai-cad', version: 1, parts: pieces.flatMap((p) => toParts(p, pieces)) })
    if (i % 25 === 0) {
      samples.push({ build: i, mb: mb(), rss: Math.round(process.memoryUsage().rss / 1e6) })
      log(`build ${String(i).padStart(4)}: engine ${String(mb()).padStart(5)} MB, process ${Math.round(process.memoryUsage().rss / 1e6)} MB, ${((Date.now() - started) / 1000).toFixed(0)} s`)
    }
  }
  // Growth over the second half shows a leak; the first half includes the caches filling up.
  const half = samples[Math.floor(samples.length / 2)]
  const last = samples.at(-1)!
  log(`second half: engine ${half.mb} -> ${last.mb} MB, process ${half.rss} -> ${last.rss} MB`)
  expect(last.rss, 'process memory in the second half').toBeLessThan(half.rss * 1.25 + 100)
})
