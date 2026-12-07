import { app, BrowserWindow, dialog, ipcMain, Menu, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron'
import { readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { z } from 'zod'
import { documentSchema, emptyDocument, partSchema } from '../shared/schema'
import type { AiStatus, ChatEvent, ExportFormat, MenuCommand, Result, Transcript, VoiceAccess } from '../shared/types'
import { Agent, explainError } from './agent'
import { WorkerKernel } from './kernel/client'
import { writeSafely } from './files'
import { LocalAgent } from './local-agent'
import { log, logPath } from './log'
import { listModels, pullModel, sameModel } from './ollama'
import createKernelWorker from './kernel/worker?nodeWorker'
import { Recovery } from './recovery'
import { Session } from './session'
import { SettingsStore } from './settings'
import { Speech } from './speech'
import { downloadModel, hasModel, VOICE_MODEL } from './speech/model'

const FILE_FILTER = [{ name: 'AI CAD model', extensions: ['aicad'] }]
const isMac = process.platform === 'darwin'

// Something we didn't foresee. Keep running: the document is still intact, and the log says what happened.
process.on('uncaughtException', (e) => log('error', 'Uncaught exception', e))
process.on('unhandledRejection', (e) => log('error', 'Unhandled rejection', e))

let window: BrowserWindow | null = null
let settings: SettingsStore
let chatAbort: AbortController | null = null

const send = (channel: string, payload: unknown) => {
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
}

const session = new Session(
  new WorkerKernel(() => createKernelWorker({})),
  () => {
    send('state', session.state())
    prepareSoon()
    window?.setDocumentEdited(session.dirty)
    window?.setTitle(`${session.state().fileName}${session.dirty && !isMac ? ' *' : ''} - AI CAD`)
    autosaveSoon()
  },
  (path) => basename(path, extname(path))
)
const agent = new Agent(session)
const localAgent = new LocalAgent(session)

function prepareAi() {
  const { provider, model } = settings.view()
  if (provider === 'ollama') void localAgent.prepare(model)
}
let prepareTimer: NodeJS.Timeout | undefined
/** After the model changes. Waits for a pause so a run of edits only costs one. */
function prepareSoon() {
  clearTimeout(prepareTimer)
  prepareTimer = setTimeout(prepareAi, 600)
}
const voicePath = join(app.getPath('userData'), 'models', VOICE_MODEL.file)
const speech = new Speech(voicePath)
let voiceDownload: Promise<void> | null = null
let modelDownload: Promise<void> | null = null
const forgetConversation = () => {
  agent.reset()
  localAgent.reset()
}

async function attempt(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn()
    return { ok: true }
  } catch (e) {
    log('warn', 'Action failed', e)
    return { ok: false, error: e instanceof z.ZodError ? z.prettifyError(e) : e instanceof Error ? e.message : String(e) }
  }
}

const whenIdle = (fn: () => Promise<unknown>) =>
  attempt(() => {
    if (session.busy) throw new Error('Wait for the AI to finish, or stop it first.')
    return fn()
  })

// ---- Files ----

// ---- Autosave ----

const recovery = new Recovery(join(app.getPath('userData'), 'recovery.json'), (e) => log('warn', 'Autosave problem', e))
let autosaveTimer: NodeJS.Timeout | undefined
/** Unsaved work is copied aside shortly after each change, so a crash or force-quit can't lose it. */
function autosaveSoon() {
  clearTimeout(autosaveTimer)
  autosaveTimer = setTimeout(() => {
    // Halfway through a request the model may be half-built; its end calls this again.
    if (!session.busy) void recovery.update(session.doc, session.path, session.dirty)
  }, 1000)
}

async function offerRecovery() {
  const found = await recovery.read()
  if (!found || !window) return
  const win = window
  if (!win.isVisible()) await new Promise<void>((resolve) => win.once('ready-to-show', () => resolve()))
  const name = found.path ? basename(found.path, extname(found.path)) : 'Untitled'
  const when = new Date(found.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    message: 'Restore your unsaved changes?',
    detail: `AI CAD closed before “${name}” was saved. Its changes up to ${when} were kept.`,
    buttons: ['Restore', "Don't Restore"],
    defaultId: 0,
    cancelId: 1
  })
  if (response !== 0) return recovery.discard()
  try {
    await session.load(found.doc, found.path, true)
    log('info', 'Restored unsaved work')
  } catch (e) {
    log('error', 'Restoring unsaved work failed', e)
    dialog.showErrorBox("Couldn't restore the changes", e instanceof Error ? e.message : String(e))
  }
}

async function saveDocument(saveAs = false): Promise<boolean> {
  let path = saveAs ? null : session.path
  if (!path) {
    const result = await dialog.showSaveDialog(window!, { defaultPath: `${session.state().fileName}.aicad`, filters: FILE_FILTER })
    if (result.canceled || !result.filePath) return false
    path = result.filePath
  }
  const doc = session.doc
  await writeSafely(path, JSON.stringify(doc, null, 2))
  session.markSaved(doc, path)
  app.addRecentDocument(path)
  return true
}

async function confirmDiscard(): Promise<boolean> {
  if (!session.dirty) return true
  const { response } = await dialog.showMessageBox(window!, {
    type: 'warning',
    message: `Save changes to “${session.state().fileName}”?`,
    detail: "Your changes will be lost if you don't save them.",
    buttons: ['Save', 'Cancel', "Don't Save"],
    defaultId: 0,
    cancelId: 1
  })
  if (response === 0) return saveDocument()
  return response === 2
}

async function openPath(path: string) {
  const name = basename(path)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    throw new Error(code === 'ENOENT' ? `${name} doesn't exist any more. It may have been moved or deleted.`
      : code === 'EACCES' || code === 'EPERM' ? `AI CAD isn't allowed to read ${name}.`
      : `${name} couldn't be read.`)
  }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`${name} is damaged or isn't an AI CAD model.`)
  }
  const parsed = documentSchema.safeParse(json)
  if (!parsed.success) {
    log('warn', `Rejected ${name}`, z.prettifyError(parsed.error))
    throw new Error(`${name} isn't a model this version can open.`)
  }
  await session.load(parsed.data, path)
  forgetConversation()
  app.addRecentDocument(path)
}

async function fileAction(title: string, fn: () => Promise<unknown>) {
  const result = await whenIdle(fn)
  if (!result.ok) dialog.showErrorBox(title, result.error)
}

const newFile = () => fileAction("Couldn't start a new model", async () => {
  if (!(await confirmDiscard())) return
  await session.load(emptyDocument(), null)
  forgetConversation()
})
const openFile = (path?: string) => fileAction("Couldn't open that file", async () => {
  if (!(await confirmDiscard())) return
  if (!path) {
    const result = await dialog.showOpenDialog(window!, { properties: ['openFile'], filters: FILE_FILTER })
    path = result.filePaths[0]
  }
  if (path) await openPath(path)
})
const save = (as = false) => fileAction("Couldn't save", () => saveDocument(as))

async function exportModel(format: ExportFormat, partIds: string[] | null) {
  if (!session.doc.parts.length) throw new Error('There is nothing to export yet.')
  const only = partIds?.length === 1 ? session.doc.parts.find((p) => p.id === partIds[0]) : undefined
  const name = (only?.name ?? session.state().fileName).replace(/[/\\:*?"<>|]/g, '-')
  const result = await dialog.showSaveDialog(window!, {
    defaultPath: `${name}.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }]
  })
  if (result.canceled || !result.filePath) return
  await writeSafely(result.filePath, await session.export(format, partIds))
}

// ---- Window and menu ----

function buildMenu() {
  const command = (label: string, accelerator: string, name: MenuCommand): MenuItemConstructorOptions => ({
    label, accelerator, click: () => send('menu', name)
  })
  const exportItem = (label: string, format: ExportFormat): MenuItemConstructorOptions => ({
    label, click: () => fileAction("Couldn't export", () => exportModel(format, null))
  })
  const settingsItem = command('Settings…', 'CmdOrCtrl+,', 'settings')
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' }, { type: 'separator' }, settingsItem, { type: 'separator' },
            { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }
          ]
        } as MenuItemConstructorOptions]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New', accelerator: 'CmdOrCtrl+N', click: () => newFile() },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => openFile() },
        // Filled in by macOS from addRecentDocument; choosing one arrives as "open-file".
        ...(isMac ? [{ role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] } as MenuItemConstructorOptions] : []),
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => save() },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => save(true) },
        { type: 'separator' },
        { label: 'Export', submenu: [
          exportItem('3MF (separate parts in colour)…', '3mf'), exportItem('STL (one solid)…', 'stl'), exportItem('STEP (for other CAD)…', 'step')
        ] },
        ...(isMac ? [] : [{ type: 'separator' } as const, settingsItem, { role: 'quit' } as const])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        command('Undo', 'CmdOrCtrl+Z', 'undo'),
        command('Redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', 'redo'),
        { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        command('Zoom to Fit', 'CmdOrCtrl+0', 'fit'), { type: 'separator' }, { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const, { role: 'reload' } as const])
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Show Log File', click: () => shell.showItemInFolder(logPath()) },
        ...(isMac ? [] : [{ type: 'separator' } as const, { role: 'about' } as const])
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 960, minHeight: 600, show: false,
    title: 'AI CAD',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  })
  window = win
  win.once('ready-to-show', () => win.show())
  let closing = false
  win.on('close', (event) => {
    if (closing || !session.dirty) return
    event.preventDefault()
    void attempt(async () => {
      if (!(await confirmDiscard())) return
      closing = true
      win.close()
    }).then((r) => { if (!r.ok) dialog.showErrorBox("Couldn't save", r.error) })
  })
  win.on('closed', () => {
    clearTimeout(prepareTimer)
    // Every way to get here has already saved, or asked about unsaved changes.
    clearTimeout(autosaveTimer)
    recovery.close()
    chatAbort?.abort()
    speech.stop()
    window = null
    app.quit()
  })
  // Our page may use the microphone. Nothing may use anything else.
  const { session: web } = win.webContents
  const allowed = (permission: string, kinds: (string | undefined)[]) => permission === 'media' && kinds.every((k) => k === 'audio')
  web.setPermissionRequestHandler((_wc, permission, done, details) =>
    done(allowed(permission, ('mediaTypes' in details && details.mediaTypes) || [])))
  web.setPermissionCheckHandler((_wc, permission, _origin, details) => allowed(permission, details.mediaType ? [details.mediaType] : []))

  // The window only ever shows our own page; real links open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())

  // The document lives in this process, so a crashed page can simply be reloaded with nothing lost.
  let reloads: number[] = []
  win.webContents.on('render-process-gone', (_e, details) => {
    log('error', 'Window content stopped', details)
    if (details.reason === 'clean-exit' || win.isDestroyed()) return
    // Something that crashes on every load would otherwise reload forever.
    reloads = [...reloads.filter((t) => Date.now() - t < 60_000), Date.now()]
    if (reloads.length <= 3) win.webContents.reload()
    else dialog.showErrorBox('AI CAD stopped working', `The window keeps crashing. Save from the File menu if you can, then restart the app. Details are in ${logPath()}.`)
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

// ---- Renderer API ----

function registerIpc() {
  ipcMain.handle('getState', () => session.state())
  ipcMain.handle('getSettings', () => settings.view())
  ipcMain.handle('listModels', () => listModels())
  ipcMain.handle('saveSettings', (_e, patch) => {
    const saved = settings.save(patch)
    prepareSoon()
    return saved
  })
  ipcMain.handle('prepareAi', () => prepareAi())
  ipcMain.handle('aiStatus', async (): Promise<AiStatus> => {
    const { provider, model } = settings.view()
    if (provider === 'anthropic') return settings.apiKey() ? 'ready' : 'needs-key'
    const models = await listModels()
    if (models === null) return 'no-ollama'
    return models.some((m) => sameModel(m, model)) ? 'ready' : 'no-model'
  })
  ipcMain.handle('installModel', () => attempt(async () => {
    const { model } = settings.view()
    log('info', `Downloading ${model} through Ollama`)
    await (modelDownload ??= pullModel(model, (f) => send('modelProgress', f)).finally(() => { modelDownload = null }))
    prepareAi()
  }))
  ipcMain.handle('putPart', (_e, part) => whenIdle(async () => session.putParts([partSchema.parse(part)])))
  ipcMain.handle('deletePart', (_e, id) => whenIdle(() => session.deleteParts([String(id)])))
  ipcMain.handle('openFile', (_e, path) => {
    if (typeof path === 'string' && extname(path).toLowerCase() === '.aicad') return openFile(path)
  })
  ipcMain.handle('undo', () => whenIdle(() => session.undo()))
  ipcMain.handle('redo', () => whenIdle(() => session.redo()))
  ipcMain.handle('exportModel', (_e, format, partIds) =>
    whenIdle(() => exportModel(
      z.enum(['stl', '3mf', 'step']).parse(format),
      z.array(z.string()).nullable().parse(partIds)
    )))
  ipcMain.handle('voiceAccess', async (): Promise<VoiceAccess> => {
    if (!(await hasModel(voicePath))) return 'needs-model'
    // Both get ready while the user is still talking.
    prepareAi()
    speech.warm()
    if (isMac) return (await systemPreferences.askForMediaAccess('microphone')) ? 'ready' : 'denied'
    return systemPreferences.getMediaAccessStatus('microphone') === 'denied' ? 'denied' : 'ready'
  })
  ipcMain.handle('downloadVoice', () => attempt(() =>
    (voiceDownload ??= downloadModel(voicePath, (f) => send('voiceProgress', f)).finally(() => { voiceDownload = null }))))
  ipcMain.handle('openMicSettings', () => shell.openExternal(
    isMac ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone' : 'ms-settings:privacy-microphone'))
  ipcMain.handle('transcribe', async (_e, audio): Promise<Transcript> => {
    if (!(audio instanceof ArrayBuffer) || audio.byteLength > 16_000 * 2 * 90) return { ok: false, error: 'That recording is too long.' }
    try {
      return { ok: true, text: await speech.transcribe(audio) }
    } catch (e) {
      log('warn', 'Speech recognition failed', e)
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('cancelChat', () => chatAbort?.abort())
  ipcMain.handle('chat', async (_e, text, selectedId): Promise<Result> => {
    const { bed, unit, askQuestions, provider, model } = settings.view()
    const apiKey = provider === 'anthropic' ? settings.apiKey() : null
    if (provider === 'anthropic' && !apiKey) {
      return { ok: false, error: 'Add your Anthropic API key in Settings, or switch to Ollama, which is free.', openSettings: true }
    }
    if (session.busy) return { ok: false, error: 'Still working on the previous request.' }
    const abort = (chatAbort = new AbortController())
    try {
      const prompt = z.string().min(1).max(20_000).parse(text)
      const context = {
        bed, unit, askQuestions, signal: abort.signal,
        selectedId: typeof selectedId === 'string' ? selectedId : null,
        emit: (event: ChatEvent) => send('chat', event)
      }
      if (apiKey) await agent.run(prompt, { ...context, apiKey })
      else await localAgent.run(prompt, { ...context, model })
      return { ok: true }
    } catch (e) {
      if (abort.signal.aborted) return { ok: false, error: 'Stopped. Nothing was changed.', cancelled: true }
      log('warn', `Request failed (${provider}${provider === 'ollama' ? ` ${model}` : ''})`, e)
      return { ok: false, ...explainError(e) }
    } finally {
      if (chatAbort === abort) chatAbort = null
    }
  })
}

let pendingOpen: string | null = null
app.on('open-file', (event, path) => {
  event.preventDefault()
  if (window) void openFile(path)
  else pendingOpen = path
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    window?.show()
    const path = argv.find((a) => a.endsWith('.aicad'))
    if (path) void openFile(path)
  })
  void app.whenReady().then(() => {
    log('info', `Starting AI CAD ${app.getVersion()} on ${process.platform} ${process.arch}, Electron ${process.versions.electron}`)
    app.setAboutPanelOptions({
      applicationName: 'AI CAD',
      applicationVersion: app.getVersion(),
      version: '',
      credits: 'Geometry by Open CASCADE Technology (LGPL-2.1) through replicad (MIT). ' +
        'Speech recognition by whisper.cpp (MIT). 3D view by three.js (MIT). The Open CASCADE licence is included with the app.'
    })
    // Packaged builds get the icon from electron-builder; this is only so development looks the same.
    if (isMac && !app.isPackaged) app.dock?.setIcon(join(import.meta.dirname, '../../build/icon.png'))
    settings = new SettingsStore()
    registerIpc()
    buildMenu()
    createWindow()
    prepareAi()
    const path = pendingOpen ?? (app.isPackaged ? process.argv.slice(1).find((a) => a.endsWith('.aicad')) : undefined)
    // Lost work comes first; opening a file afterwards still asks before replacing it.
    void offerRecovery().finally(() => { if (path) void openFile(path) })
  })
}
