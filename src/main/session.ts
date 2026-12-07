import { emptyDocument, type CadDocument, type Part } from '../shared/schema'
import type { AppState, BuiltPart, ExportFormat } from '../shared/types'
import type { Kernel } from './kernel/client'

/**
 * Owns the open document. A change is only accepted once the kernel has built it,
 * so the document on screen, on disk and in the undo history is always valid.
 */
export class Session {
  doc: CadDocument = emptyDocument()
  built: BuiltPart[] = []
  path: string | null = null
  busy = false
  docKey = 0
  private saved: CadDocument = this.doc
  private undoStack: CadDocument[] = []
  private redoStack: CadDocument[] = []
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private kernel: Kernel, private onChange: () => void, private fileLabel: (p: string) => string = (p) => p) {}

  get dirty() {
    return this.doc !== this.saved
  }

  state(): AppState {
    return {
      doc: this.doc, built: this.built, busy: this.busy, dirty: this.dirty, docKey: this.docKey,
      canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0,
      fileName: this.path ? this.fileLabel(this.path) : 'Untitled'
    }
  }

  /** Run one change at a time; each sees the result of the one before. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn)
    this.queue = run.catch(() => {})
    return run
  }

  private async show(doc: CadDocument) {
    this.built = await this.kernel.build(doc)
    this.doc = doc
  }

  private edit(change: (doc: CadDocument) => CadDocument, record: boolean): Promise<void> {
    return this.exclusive(async () => {
      const before = this.doc
      const next = change(before)
      if (next === before) return
      await this.show(next)
      if (record) {
        this.undoStack = [...this.undoStack.slice(-199), before]
        this.redoStack = []
      }
      this.onChange()
    })
  }

  putParts(parts: Part[], record = true) {
    return this.edit((doc) => {
      const next = [...doc.parts]
      for (const part of parts) {
        const i = next.findIndex((p) => p.id === part.id)
        if (i >= 0) next[i] = part
        else next.push(part)
      }
      return { ...doc, parts: next }
    }, record)
  }

  /** Replace everything with a detailed model, inside a transaction. */
  putDesign(parts: Part[], design: Record<string, unknown>[]) {
    return this.edit((doc) => ({ ...doc, parts, design }), false)
  }

  /** Go back to an earlier document inside a transaction, when a change turned out to be wrong. */
  restore(doc: CadDocument) {
    return this.edit(() => doc, false)
  }

  deleteParts(ids: string[], record = true) {
    return this.edit((doc) => {
      for (const id of ids) {
        if (!doc.parts.some((p) => p.id === id)) throw new Error(`There is no part "${id}".`)
      }
      // Windows go with their wall: anything attached to a side of a deleted part goes too.
      const gone = new Set(ids)
      for (let size = 0; size !== gone.size;) {
        size = gone.size
        for (const p of doc.parts) if (p.placement.mode === 'face' && gone.has(p.placement.target)) gone.add(p.id)
      }
      const parts = doc.parts
        .filter((p) => !gone.has(p.id))
        .map((p): Part => {
          // Parts that rested on a deleted part stay where they are.
          if (p.placement.mode !== 'against' || !gone.has(p.placement.target)) return p
          return { ...p, placement: { mode: 'at', position: this.built.find((b) => b.id === p.id)!.origin } }
        })
      return { ...doc, parts, ...(parts.length ? {} : { design: undefined }) }
    }, record)
  }

  /** Group several edits into one undo step; everything is rolled back if fn throws. */
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('Still working on the previous request.')
    this.busy = true
    this.onChange()
    let before = this.doc
    try {
      await this.exclusive(async () => { before = this.doc })
      const result = await fn()
      if (this.doc !== before) {
        this.undoStack = [...this.undoStack.slice(-199), before]
        this.redoStack = []
      }
      return result
    } catch (e) {
      await this.exclusive(async () => { if (this.doc !== before) await this.show(before) })
      throw e
    } finally {
      this.busy = false
      this.onChange()
    }
  }

  private step(from: 'undoStack' | 'redoStack', to: 'undoStack' | 'redoStack') {
    return this.exclusive(async () => {
      const target = this[from].at(-1)
      if (!target) return
      const current = this.doc
      await this.show(target)
      this[from] = this[from].slice(0, -1)
      this[to] = [...this[to], current]
      this.onChange()
    })
  }
  undo() { return this.step('undoStack', 'redoStack') }
  redo() { return this.step('redoStack', 'undoStack') }

  /** unsaved: the document is recovered work that was never saved, so it starts out with unsaved changes. */
  load(doc: CadDocument, path: string | null, unsaved = false) {
    return this.exclusive(async () => {
      await this.show(doc)
      this.saved = unsaved ? emptyDocument() : doc
      this.path = path
      this.undoStack = []
      this.redoStack = []
      this.docKey++
      this.onChange()
    })
  }

  export(format: ExportFormat, partIds: string[] | null) {
    return this.exclusive(() => this.kernel.exportModel(this.doc, format, partIds))
  }

  markSaved(doc: CadDocument, path: string) {
    this.saved = doc
    this.path = path
    this.onChange()
  }
}
