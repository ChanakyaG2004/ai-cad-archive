import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { build, exportModel } from '../src/main/kernel/build'
import { Recovery } from '../src/main/recovery'
import { Session } from '../src/main/session'
import { documentSchema } from '../src/shared/schema'

const doc = documentSchema.parse({ format: 'ai-cad', version: 1, parts: [{ id: 'a', name: 'A', base: { kind: 'box', x: 10, y: 10, z: 10 } }] })
const empty = documentSchema.parse({ format: 'ai-cad', version: 1, parts: [] })
let file: string, errors: unknown[], recovery: Recovery
beforeEach(() => {
  file = join(mkdtempSync(join(tmpdir(), 'aicad-recovery-')), 'recovery.json')
  errors = []
  recovery = new Recovery(file, (e) => errors.push(e))
})

it('keeps unsaved work and gives it back', async () => {
  await recovery.update(doc, '/models/bracket.aicad', true)
  const found = await new Recovery(file).read()
  expect(found).toMatchObject({ path: '/models/bracket.aicad', doc })
  expect(Date.now() - found!.savedAt).toBeLessThan(5000)
})

it('keeps nothing once the work is saved, or when there is nothing to lose', async () => {
  await recovery.update(doc, null, true)
  await recovery.update(doc, '/m.aicad', false)
  expect(existsSync(file)).toBe(false)
  await recovery.update(empty, null, true)
  expect(existsSync(file)).toBe(false)
})

it('writes one at a time, so the last change wins', async () => {
  const bigger = { ...doc, parts: [{ ...doc.parts[0], base: { kind: 'box' as const, x: 20, y: 10, z: 10 } }] }
  await Promise.all([recovery.update(doc, null, true), recovery.update(bigger, null, true)])
  expect((await recovery.read())!.doc).toEqual(bigger)
})

it('leaves nothing behind after closing normally, even with a write still going', async () => {
  const pending = recovery.update(doc, null, true)
  recovery.close()
  await pending
  await recovery.update(doc, null, true)
  expect(existsSync(file)).toBe(false)
})

it('throws away a damaged copy instead of offering it', async () => {
  writeFileSync(file, '{"path": null, "savedAt": 1, "doc": {"format": "something else"}}')
  expect(await recovery.read()).toBeNull()
  expect(existsSync(file)).toBe(false)
  expect(errors).toHaveLength(1)
  expect(await recovery.read()).toBeNull()
})

it('a restored model starts out with unsaved changes', async () => {
  const session = new Session({ build, exportModel }, () => {})
  await session.load(doc, '/m.aicad', true)
  expect(session.state()).toMatchObject({ dirty: true, fileName: '/m.aicad', canUndo: false })
  await session.load(doc, '/m.aicad')
  expect(session.dirty).toBe(false)
})
