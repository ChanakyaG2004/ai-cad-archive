import { useCallback, useEffect, useRef, useState } from 'react'
import { Recorder } from './recorder'

export type VoiceState = 'idle' | 'starting' | 'listening' | 'working'
const MAX_MS = 60_000
/** Shorter than this is a tap, not speech. */
const MIN_MS = 350

interface Options {
  onText: (text: string) => void
  onProblem: (message: string) => void
  onNeedsModel: () => void
  onNeedsPermission: () => void
}

/** Push to talk: begin() on press, end() on release. */
export function useVoice(options: Options) {
  const [state, setState] = useState<VoiceState>('idle')
  const [level, setLevel] = useState(0)
  const latest = useRef(options)
  latest.current = options
  // Each press gets a number, so a release during start-up cancels exactly that press.
  const press = useRef(0)
  const active = useRef<{ recorder: Recorder; since: number } | null>(null)
  const busy = useRef(false)

  const finish = useCallback(async (keep: boolean) => {
    press.current++
    const current = active.current
    active.current = null
    if (!current) {
      if (!busy.current) setState('idle')
      return
    }
    if (!keep || performance.now() - current.since < MIN_MS) {
      current.recorder.cancel()
      setState('idle')
      if (keep) latest.current.onProblem('Keep holding while you talk, then let go.')
      return
    }
    busy.current = true
    setState('working')
    try {
      const r = await window.cad.transcribe(await current.recorder.stop())
      if (!r.ok) latest.current.onProblem(r.error)
      else if (r.text) latest.current.onText(r.text)
      else latest.current.onProblem("I didn't hear anything. Check that the right microphone is selected in your sound settings.")
    } catch {
      latest.current.onProblem("That recording couldn't be read. Try again.")
    } finally {
      busy.current = false
      setState('idle')
    }
  }, [])

  const begin = useCallback(async () => {
    if (active.current || busy.current) return
    const mine = ++press.current
    setState('starting')
    const access = await window.cad.voiceAccess()
    if (access !== 'ready') {
      if (press.current === mine) setState('idle')
      if (access === 'needs-model') latest.current.onNeedsModel()
      else latest.current.onNeedsPermission()
      return
    }
    if (press.current !== mine) return
    try {
      const recorder = await Recorder.start()
      if (press.current !== mine) return recorder.cancel()
      active.current = { recorder, since: performance.now() }
      setState('listening')
    } catch (e) {
      if (press.current === mine) setState('idle')
      latest.current.onProblem(
        e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found.' : "The microphone couldn't be started."
      )
    }
  }, [])

  const end = useCallback(() => void finish(true), [finish])
  const cancel = useCallback(() => void finish(false), [finish])

  useEffect(() => {
    if (state !== 'listening') return setLevel(0)
    const meter = setInterval(() => setLevel(active.current?.recorder.level() ?? 0), 60)
    const limit = setTimeout(end, MAX_MS)
    return () => { clearInterval(meter); clearTimeout(limit) }
  }, [state, end])

  useEffect(() => {
    // Releasing the key in another window never reaches us, so leaving counts as letting go.
    window.addEventListener('blur', end)
    return () => { window.removeEventListener('blur', end); cancel() }
  }, [end, cancel])

  return { state, level, begin, end, cancel }
}
