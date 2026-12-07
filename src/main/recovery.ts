import { readFile, rm } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { z } from 'zod'
import { documentSchema, type CadDocument } from '../shared/schema'
import { writeSafely } from './files'

const recoverySchema = z.object({
  /** Where the model was saved before, if anywhere. */
  path: z.string().nullable(),
  savedAt: z.number(),
  doc: documentSchema
})
export type Recovered = z.output<typeof recoverySchema>

/**
 * A copy of unsaved work, so a crash or a force-quit doesn't lose it. It exists only while
 * there are unsaved changes; saving, or closing the normal way, removes it.
 */
export class Recovery {
  private writing: Promise<void> = Promise.resolve()
  private closed = false

  constructor(private file: string, private onError: (e: unknown) => void = () => {}) {}

  /** Keep this as the latest unsaved work, or forget it when there is none. Writes run one at a time. */
  update(doc: CadDocument, path: string | null, unsaved: boolean): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (this.closed) return
      try {
        if (unsaved && doc.parts.length) await writeSafely(this.file, JSON.stringify({ path, savedAt: Date.now(), doc }))
        else await rm(this.file, { force: true })
      } catch (e) {
        this.onError(e)
      }
      // Closed while that was being written: the app is quitting on purpose.
      if (this.closed) rmSync(this.file, { force: true })
    })
    return this.writing
  }

  /** What was left behind last time, if it is still readable. Anything else is thrown away. */
  async read(): Promise<Recovered | null> {
    let text: string
    try {
      text = await readFile(this.file, 'utf8')
    } catch {
      return null
    }
    try {
      return recoverySchema.parse(JSON.parse(text))
    } catch (e) {
      this.onError(e)
      await this.discard()
      return null
    }
  }

  discard(): Promise<void> {
    return rm(this.file, { force: true }).catch(this.onError)
  }

  /** The app is closing normally, with the user's choice about unsaved work already made. Synchronous, so it finishes before exit. */
  close() {
    this.closed = true
    try {
      rmSync(this.file, { force: true })
    } catch (e) {
      this.onError(e)
    }
  }
}
