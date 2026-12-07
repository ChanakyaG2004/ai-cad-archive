import { utilityProcess, type UtilityProcess } from 'electron'
import processPath from './process?modulePath'

const IDLE_MS = 5 * 60_000
const TIMEOUT_MS = 60_000

/** Starts the speech process when needed and frees its memory after a few quiet minutes. */
export class Speech {
  private child: UtilityProcess | null = null
  private pending = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>()
  private idle: NodeJS.Timeout | undefined
  private nextId = 1

  constructor(private modelPath: string) {}

  /** Load the model while the user is still speaking. */
  warm() {
    if (this.child) return
    this.child = this.start()
    this.child.postMessage({ id: 0, modelPath: this.modelPath })
    this.idle = setTimeout(() => this.stop(), IDLE_MS)
  }

  /** audio: 16 kHz mono, 16-bit. */
  transcribe(audio: ArrayBuffer): Promise<string> {
    clearTimeout(this.idle)
    const child = (this.child ??= this.start())
    const id = this.nextId++
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => this.stop('Speech recognition took too long. Try again.'), TIMEOUT_MS)
      this.pending.set(id, { resolve, reject, timer })
      child.postMessage({ id, modelPath: this.modelPath, audio })
    })
  }

  private start(): UtilityProcess {
    const child = utilityProcess.fork(processPath, [], { serviceName: 'AI CAD Speech', stdio: 'ignore' })
    child.on('message', ({ id, text, error }: { id: number; text?: string; error?: string }) => {
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      clearTimeout(p.timer)
      if (error) p.reject(new Error(`Speech recognition failed: ${error}`))
      else p.resolve(text ?? '')
      if (!this.pending.size) this.idle = setTimeout(() => this.stop(), IDLE_MS)
    })
    child.on('exit', () => {
      if (this.child === child) this.stop('Speech recognition stopped unexpectedly. Try again.')
    })
    return child
  }

  stop(reason = 'Speech recognition was stopped.') {
    clearTimeout(this.idle)
    const child = this.child
    this.child = null
    child?.kill()
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error(reason))
    }
    this.pending.clear()
  }
}
