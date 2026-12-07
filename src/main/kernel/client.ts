import type { Worker } from 'node:worker_threads'
import type { CadDocument } from '../../shared/schema'
import type { BuiltPart, ExportFormat } from '../../shared/types'
import type { KernelRequest } from './worker'

export interface Kernel {
  build(doc: CadDocument): Promise<BuiltPart[]>
  exportModel(doc: CadDocument, format: ExportFormat, partIds: string[] | null): Promise<Uint8Array>
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

/** Runs the kernel off the main thread, and restarts it if an operation hangs or crashes. */
export class WorkerKernel implements Kernel {
  private worker: Worker | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1

  constructor(private spawn: () => Worker, private timeoutMs = 60_000) {}

  build(doc: CadDocument) {
    return this.call<BuiltPart[]>({ op: 'build', doc })
  }
  exportModel(doc: CadDocument, format: ExportFormat, partIds: string[] | null) {
    return this.call<Uint8Array>({ op: 'export', doc, format, partIds })
  }

  private call<T>(req: WithoutId<KernelRequest>): Promise<T> {
    const worker = (this.worker ??= this.start())
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => this.reset(worker, 'That shape took too long to compute, so it was stopped. Try something simpler.'),
        this.timeoutMs
      )
      this.pending.set(id, { resolve, reject, timer })
      worker.postMessage({ id, ...req })
    })
  }

  private start(): Worker {
    const worker = this.spawn()
    worker.on('message', ({ id, value, error }) => {
      const p = this.pending.get(id)
      if (!p) return
      this.pending.delete(id)
      clearTimeout(p.timer)
      if (error) p.reject(new Error(error))
      else p.resolve(value)
    })
    worker.on('error', (e: unknown) => this.reset(worker, `The geometry engine crashed and was restarted (${e instanceof Error ? e.message : String(e)}).`))
    worker.on('exit', () => this.reset(worker, 'The geometry engine stopped and was restarted.'))
    return worker
  }

  private reset(worker: Worker, reason: string) {
    if (this.worker !== worker) return
    this.worker = null
    void worker.terminate()
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new Error(reason))
    }
    this.pending.clear()
  }
}
