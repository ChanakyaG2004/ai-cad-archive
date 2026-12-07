import { parentPort } from 'node:worker_threads'
import type { CadDocument } from '../../shared/schema'
import type { ExportFormat } from '../../shared/types'
import { build, BuildError, exportModel } from './build'

export type KernelRequest =
  | { id: number; op: 'build'; doc: CadDocument }
  | { id: number; op: 'export'; doc: CadDocument; format: ExportFormat; partIds: string[] | null }

parentPort!.on('message', async (req: KernelRequest) => {
  try {
    const value = req.op === 'build' ? await build(req.doc) : await exportModel(req.doc, req.format, req.partIds)
    parentPort!.postMessage({ id: req.id, value })
  } catch (e) {
    const error = e instanceof BuildError ? e.message : `Geometry engine error: ${e instanceof Error ? e.message : String(e)}`
    parentPort!.postMessage({ id: req.id, error })
  }
})
