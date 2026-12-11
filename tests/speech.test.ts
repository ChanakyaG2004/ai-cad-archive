import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { downloadModel, hasModel } from '../src/main/speech/model'
import { cleanTranscript, VOICE_HINT } from '../src/main/speech/text'

const data = Buffer.alloc(300_000, 'voice')
let server: Server, dir: string, path: string, status: number
const model = (extra = {}) => ({
  file: 'm.bin', url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, bytes: data.length,
  sha256: createHash('sha256').update(data).digest('hex'), ...extra
})
beforeEach(async () => {
  status = 200
  dir = join(mkdtempSync(join(tmpdir(), 'aicad-voice-')), 'models')
  path = join(dir, 'm.bin')
  server = createServer((_req, res) => { res.writeHead(status).end(data) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
})
afterEach(() => { server.closeAllConnections(); server.close() })

it('downloads, verifies and reports progress', async () => {
  const seen: number[] = []
  expect(await hasModel(path, model())).toBe(false)
  await downloadModel(path, (f) => seen.push(f), undefined, model())
  expect(readFileSync(path).equals(data)).toBe(true)
  expect(await hasModel(path, model())).toBe(true)
  expect(seen.at(-1)).toBe(1)
})
it('never keeps a damaged or failed download', async () => {
  await expect(downloadModel(path, () => {}, undefined, model({ sha256: 'nope' }))).rejects.toThrow(/damaged/)
  status = 503
  await expect(downloadModel(path, () => {}, undefined, model())).rejects.toThrow(/503/)
  expect(existsSync(path)).toBe(false)
  expect(readdirSync(dir)).toEqual([])
})
it('tidies what Whisper writes', () => {
  expect(cleanTranscript(' [BLANK_AUDIO]')).toBe('')
  expect(cleanTranscript(' (upbeat music) ')).toBe('')
  expect(cleanTranscript(' Add 4M3 clearance  holes.')).toBe('Add 4 M3 clearance holes.')
  expect(cleanTranscript('Make it 15 mm taller.')).toBe('Make it 15 mm taller.')
})
it('gives Whisper no sizes to copy', () => {
  expect(VOICE_HINT.replace(/\b(M\d|3D)\b/g, '')).not.toMatch(/\d/)
})
