import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Whisper "small", English, compressed. It got every number right in testing; "base" misheard CAD words. */
export const VOICE_MODEL = {
  file: 'ggml-small.en-q5_1.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en-q5_1.bin',
  bytes: 190_098_681,
  sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30'
}
type Model = typeof VOICE_MODEL

/** The file only gets its final name once its checksum is verified, so being there means it's good. */
export const hasModel = (path: string, model: Model = VOICE_MODEL) =>
  stat(path).then((s) => s.size === model.bytes, () => false)

export async function downloadModel(path: string, onProgress: (fraction: number) => void, signal?: AbortSignal, model: Model = VOICE_MODEL) {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.download`
  try {
    const response = await fetch(model.url, { signal }).catch((e) => {
      if (signal?.aborted) throw e
      throw new Error("Couldn't download the voice model. Check your internet connection.")
    })
    if (!response.ok || !response.body) throw new Error(`Couldn't download the voice model (${response.status}). Try again later.`)
    const hash = createHash('sha256')
    let received = 0
    let shown = -1
    const watch = new Transform({
      transform(chunk: Buffer, _enc, done) {
        received += chunk.length
        hash.update(chunk)
        const percent = Math.min(100, Math.floor((received / model.bytes) * 100))
        if (percent !== shown) onProgress((shown = percent) / 100)
        done(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(response.body as any), watch, createWriteStream(temp), { signal })
    if (hash.digest('hex') !== model.sha256) throw new Error('The voice model was damaged while downloading. Try again.')
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}
