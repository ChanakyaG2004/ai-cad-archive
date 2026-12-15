import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { gridFor } from '../../shared/grid'
import type { Shape } from '../../shared/schema'
import type { AiStatus, Api, AppState, ExportFormat, Result, Settings } from '../../shared/types'
import { AiSetup } from './AiSetup'
import { Inspector } from './Inspector'
import { SettingsDialog } from './SettingsDialog'
import { useVoice } from './useVoice'
import { Viewport, type View } from './viewport'

declare global {
  interface Window { cad: Api }
}

interface Message { role: 'user' | 'ai' | 'error'; text: string; assumptions?: string[]; options?: string[]; openSettings?: boolean }

const EXAMPLES = [
  'A 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar',
  'A 60 mm square box, 30 mm tall, open on top with 2 mm walls',
  'A wall hook plate with two countersunk M4 holes'
]
const STARTERS: { label: string; base: Shape }[] = [
  { label: 'Box', base: { kind: 'box', x: 40, y: 40, z: 20 } },
  { label: 'Cylinder', base: { kind: 'cylinder', d: 30, h: 30 } }
]
const isMac = navigator.userAgent.includes('Mac')

function App({ initial, initialSettings }: { initial: AppState; initialSettings: Settings }) {
  const [state, setState] = useState(initial)
  const [settings, setSettings] = useState(initialSettings)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [toast, setToast] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const viewport = useRef<Viewport | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)

  const [voiceSetup, setVoiceSetup] = useState<'model' | 'permission' | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const voice = useVoice({
    onText: (text) => {
      // Adding to words already in the box means they're still composing.
      if (settings.autoBuild && !draft.trim() && !sending && !state.busy) return void submit(text)
      setDraft((d) => (d.trim() ? `${d.trimEnd()} ${text}` : text))
      composer.current?.focus()
    },
    onProblem: setToast,
    onNeedsModel: () => setVoiceSetup('model'),
    onNeedsPermission: () => setVoiceSetup('permission')
  })

  const selected = state.doc.parts.find((p) => p.id === selectedId)
  const report = useCallback((r: Result) => { if (!r.ok) setToast(r.error) }, [])

  // Unknown at first; treated as ready so a working setup never flashes the setup card.
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const checkAi = useCallback(() => void window.cad.aiStatus().then(setAiStatus, () => {}), [])
  useEffect(() => {
    checkAi()
    window.addEventListener('focus', checkAi)
    return () => window.removeEventListener('focus', checkAi)
  }, [checkAi])
  useEffect(() => {
    // While something is missing, keep looking, so installing Ollama is noticed without a click.
    if (!aiStatus || aiStatus === 'ready') return
    const t = setInterval(checkAi, 4000)
    return () => clearInterval(t)
  }, [aiStatus, checkAi])

  useEffect(() => {
    const v = (viewport.current = new Viewport(host.current!, setSelectedId))
    return () => v.dispose()
  }, [])
  useEffect(() => viewport.current?.setBed(settings.bed), [settings.bed])
  useEffect(() => {
    viewport.current?.setParts(state.built, Object.fromEntries(state.doc.parts.flatMap((p) => (p.color ? [[p.id, p.color]] : []))))
    if (viewport.current?.needsFit()) viewport.current.fit()
  }, [state.built])
  useEffect(() => viewport.current?.select(selected?.id ?? null), [selected?.id, state.built])

  useEffect(() => window.cad.onState(setState), [])
  useEffect(() => { setMessages([]); setSelectedId(null); viewport.current?.look('iso') }, [state.docKey])
  useEffect(() => window.cad.onMenu((command) => {
    if (command === 'settings') return setShowSettings(true)
    if (command === 'fit') return viewport.current?.fit()
    // Cmd+Z in a text box should undo typing, not the model.
    const el = document.activeElement
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) document.execCommand(command)
    else void window.cad[command]().then(report)
  }), [report])
  useEffect(() => window.cad.onChat((event) => {
    if (event.type === 'status') return setStatus(event.text)
    if (event.type === 'question') {
      return setMessages((all) => [...all, { role: 'ai', text: event.text, options: event.options }])
    }
    setMessages((all) => {
      const last = all.at(-1)
      const ai: Message = last?.role === 'ai' ? last : { role: 'ai', text: '' }
      const next = event.type === 'text'
        ? { ...ai, text: ai.text + event.text }
        : { ...ai, text: ai.text && !/\s$/.test(ai.text) ? ai.text + '\n' : ai.text, assumptions: [...new Set([...(ai.assumptions ?? []), ...event.items])] }
      return [...(last?.role === 'ai' ? all.slice(0, -1) : all), next]
    })
  }), [])
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }) }, [messages, status])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 8000)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => window.cad.onVoiceProgress(setProgress), [])
  const { begin, end, cancel } = voice
  const draftEmpty = !draft
  useEffect(() => {
    let held = false
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { held = false; return cancel() }
      if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey) return
      if (held) return e.preventDefault()
      // Space still types in text boxes and presses buttons. It only means "talk" where it would do nothing useful.
      const el = document.activeElement
      const free = el === composer.current ? draftEmpty : !el || el === document.body
      if (e.repeat || !free || document.querySelector('dialog[open]')) return
      e.preventDefault()
      held = true
      void begin()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !held) return
      e.preventDefault()
      held = false
      end()
    }
    const blur = () => { held = false }
    // A clicked button keeps focus, so holding Space to talk right after Undo would undo again.
    const release = (e: Event) => {
      const el = document.activeElement
      const mouse = e.type === 'change' || (e as MouseEvent).detail > 0
      if (mouse && (el instanceof HTMLButtonElement || el instanceof HTMLSelectElement && e.type === 'change') && !el.closest('dialog')) el.blur()
    }
    window.addEventListener('click', release)
    window.addEventListener('change', release)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      window.removeEventListener('click', release)
      window.removeEventListener('change', release)
    }
  }, [draftEmpty, begin, end, cancel])

  const downloadVoice = async () => {
    setProgress(0)
    const r = await window.cad.downloadVoice()
    setProgress(null)
    if (!r.ok) return setToast(r.error)
    setVoiceSetup(null)
  }

  const submit = async (text = draft) => {
    text = text.trim()
    if (!text || sending || state.busy) return
    setDraft('')
    setSending(true)
    setStatus('Thinking')
    setMessages((m) => [...m, { role: 'user', text }])
    const r = await window.cad.chat(text, selected?.id ?? null)
    setSending(false)
    setStatus('')
    if (!r.ok) {
      // The model was rolled back, so drop any half-finished reply that claims otherwise.
      setMessages((m) => [...(m.at(-1)?.role === 'ai' ? m.slice(0, -1) : m), { role: 'error', text: r.error, openSettings: r.openSettings }])
      setDraft((d) => d || text)
      // Ollama may have been quit, or the model removed, since the last look.
      checkAi()
    }
    composer.current?.focus()
  }

  const addStarter = async ({ label, base }: (typeof STARTERS)[number]) => {
    const taken = new Set(state.doc.parts.map((p) => p.id))
    let n = 1
    while (taken.has(`${base.kind}_${n}`)) n++
    const right = state.built.length ? Math.max(...state.built.map((b) => b.bounds.max[0])) + 10 : null
    const half = (base.kind === 'box' ? base.x : 30) / 2
    const id = `${base.kind}_${n}`
    const r = await window.cad.putPart({
      id, name: `${label} ${n}`, base, features: [], rotate: [0, 0, 0], cut: false,
      placement: { mode: 'at', position: [right === null ? 0 : right + half, 0, 0] }
    })
    report(r)
    if (r.ok) setSelectedId(id)
  }

  const working = sending || state.busy
  const answering = Boolean(messages.at(-1)?.options)
  const selectedPartId = selected?.id

  useEffect(() => {
    // Delete removes the selected part, unless it's deleting text. Undo brings it back.
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.metaKey || e.ctrlKey || e.altKey || !selectedPartId || working) return
      const el = document.activeElement
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || document.querySelector('dialog[open]')) return
      e.preventDefault()
      void window.cad.deletePart(selectedPartId).then(report)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedPartId, working, report])

  useEffect(() => {
    const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'))
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      const file = [...e.dataTransfer!.files].find((f) => f.name.toLowerCase().endsWith('.aicad'))
      if (file) void window.cad.openFile(file)
      else setToast('Only AI CAD models (.aicad files) can be opened here.')
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return (
    <div className={`app${isMac ? ' mac' : ''}`}>
      <header>
        <strong>{state.fileName}{state.dirty && <span title="Unsaved changes"> •</span>}</strong>
        <div className="tools">
          {STARTERS.map((s) => <button key={s.label} disabled={working} onClick={() => addStarter(s)}>{s.label}</button>)}
          <span className="gap" />
          <button disabled={working || !state.canUndo} onClick={() => window.cad.undo().then(report)}>Undo</button>
          <button disabled={working || !state.canRedo} onClick={() => window.cad.redo().then(report)}>Redo</button>
          <span className="gap" />
          <select
            aria-label="Export" value="" disabled={working || !state.doc.parts.length}
            onChange={(e) => window.cad.exportModel(e.target.value as ExportFormat, null).then(report)}
          >
            <option value="" disabled hidden>Export</option>
            <option value="3mf">3MF, separate parts in colour</option>
            <option value="stl">STL, one solid</option>
            <option value="step">STEP, for other CAD</option>
          </select>
          <button onClick={() => setShowSettings(true)}>Settings</button>
        </div>
      </header>

      <section className="chat">
        <div className="log" ref={log} aria-live="polite">
          {aiStatus && aiStatus !== 'ready' && (
            <AiSetup status={aiStatus} settings={settings} onOpenSettings={() => setShowSettings(true)} onRecheck={checkAi} />
          )}
          {messages.length === 0 && (!aiStatus || aiStatus === 'ready') && (
            <div className="intro">
              <h1>Describe a part.</h1>
              <p>Give the sizes you care about. Anything you leave out gets a sensible value that you can change.</p>
              {EXAMPLES.map((e) => <button key={e} onClick={() => { setDraft(e); composer.current?.focus() }}>{e}</button>)}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`message ${m.role}`}>
              {m.text && <p>{m.text.trim()}</p>}
              {m.assumptions && <div className="assumed"><b>I assumed</b><ul>{m.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></div>}
              {m.options && i === messages.length - 1 && !working && (
                <div className="answers">
                  {[...m.options, 'You decide'].map((o) => <button key={o} onClick={() => submit(o)}>{o}</button>)}
                </div>
              )}
              {m.openSettings && <button onClick={() => setShowSettings(true)}>Open Settings</button>}
            </div>
          ))}
          {working && status && <p className="status">{status}…</p>}
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          {selected && <p className="context">About <b>{selected.name}</b></p>}
          <textarea
            ref={composer} value={draft} rows={3} autoFocus aria-label="Describe what to build or change"
            placeholder={answering ? 'Answer here, or hold Space' : selected ? (settings.unit === 'in' ? 'Make it 1/4 in taller' : 'Make it 5 mm taller') : state.doc.parts.length ? 'What should change?' : 'What do you want to make?'}
            onChange={(e) => {
              if (!draft) void window.cad.prepareAi()
              setDraft(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() }
            }}
          />
          {voiceSetup === 'model' && (
            <div className="setup">
              <p>Voice needs a one-time 190 MB download. After that it works offline, and recordings never leave this computer.</p>
              {progress === null
                ? <div className="row"><button type="button" onClick={() => setVoiceSetup(null)}>Not now</button><button type="button" className="primary" onClick={downloadVoice}>Download</button></div>
                : <progress value={progress} aria-label="Downloading voice" />}
            </div>
          )}
          {voiceSetup === 'permission' && (
            <div className="setup">
              <p>AI CAD isn't allowed to use the microphone. Turn it on in your privacy settings, then reopen the app.</p>
              <div className="row"><button type="button" onClick={() => setVoiceSetup(null)}>Not now</button><button type="button" onClick={() => window.cad.openMicSettings()}>Open privacy settings</button></div>
            </div>
          )}
          <div className="row">
            <button
              type="button" className={`mic ${voice.state}`} disabled={voice.state === 'working'} aria-label="Hold to talk"
              style={{ '--level': voice.level } as React.CSSProperties}
              onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); void begin() } }}
              onPointerUp={end} onPointerCancel={cancel}
              // From the keyboard there is no "hold" on a button, so a press starts and the next one stops.
              onClick={(e) => { if (e.detail === 0) voice.state === 'listening' ? end() : void begin() }}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <rect x="5.75" y="1.5" width="4.5" height="8" rx="2.25" /><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" />
              </svg>
            </button>
            <span className="hint" aria-live="polite">
              {voice.state === 'starting' ? 'Starting the microphone…' : voice.state === 'listening' ? 'Listening. Let go when done'
                : voice.state === 'working' ? 'Writing that down…' : draft ? 'Check it, then press Enter' : 'Hold Space to talk'}
            </span>
            {sending
              ? <button type="button" onClick={() => window.cad.cancelChat()}>Stop</button>
              : <button className="primary" disabled={!draft.trim() || working}>Build</button>}
          </div>
        </form>
      </section>

      <main>
        <div className="canvas" ref={host} />
        <nav className="views" aria-label="Camera">
          {(['iso', 'top', 'front', 'right'] as View[]).map((v) => (
            <button key={v} onClick={() => viewport.current?.look(v)}>{v === 'iso' ? '3D' : v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </nav>
        <p className="bed">Print bed {settings.bed[0]} × {settings.bed[1]} mm, grid squares {gridFor(settings.bed, state.built).step} mm</p>
        {toast && <div className="toast" role="alert"><p>{toast}</p><button onClick={() => setToast('')}>Dismiss</button></div>}
      </main>

      <Inspector state={state} settings={settings} selected={selected} onSelect={setSelectedId} onError={setToast} />
      {showSettings && <SettingsDialog settings={settings} onSaved={(s) => { setSettings(s); checkAi() }} onClose={() => setShowSettings(false)} />}
    </div>
  )
}

void Promise.all([window.cad.getState(), window.cad.getSettings()]).then(([initial, initialSettings]) =>
  createRoot(document.getElementById('root')!).render(<App initial={initial} initialSettings={initialSettings} />)
)
