// Runs in its own process, so a crash in the native speech library can't lose the user's model.
import whisper from '@fugood/whisper.node'
import { cleanTranscript, VOICE_HINT } from './text'

/** Without audio it just loads the model, ready for the real thing. */
export interface SpeechRequest { id: number; modelPath: string; audio?: ArrayBuffer }

type Context = Awaited<ReturnType<typeof whisper.initWhisper>>
let context: Promise<Context> | null = null

process.parentPort.on('message', async ({ data }: { data: SpeechRequest }) => {
  try {
    context ??= whisper.initWhisper({ filePath: data.modelPath, useGpu: true })
    const ready = await context
    if (!data.audio) return
    const { promise } = ready.transcribeData(data.audio, { language: 'en', temperature: 0, prompt: VOICE_HINT })
    process.parentPort.postMessage({ id: data.id, text: cleanTranscript((await promise).result) })
  } catch (e) {
    context = null
    process.parentPort.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) })
  }
})
