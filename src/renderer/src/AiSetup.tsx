import { useEffect, useState } from 'react'
import { RECOMMENDED_MODEL, type AiStatus, type Settings } from '../../shared/types'

interface Props {
  status: Exclude<AiStatus, 'ready'>
  settings: Settings
  onOpenSettings: () => void
  /** Look again, after something may have changed. */
  onRecheck: () => void
}

/** Shown in place of the chat until a request could actually run. */
export function AiSetup({ status, settings, onOpenSettings, onRecheck }: Props) {
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  useEffect(() => window.cad.onModelProgress(setProgress), [])

  const install = async () => {
    setError('')
    setProgress(0)
    const r = await window.cad.installModel()
    setProgress(null)
    if (!r.ok) setError(r.error)
    onRecheck()
  }

  if (status === 'needs-key') {
    return (
      <div className="setup-ai">
        <h1>Add your API key.</h1>
        <p>Claude needs an Anthropic API key. Or switch to Ollama, which is free and runs on this computer.</p>
        <button className="primary" onClick={onOpenSettings}>Open Settings</button>
      </div>
    )
  }
  if (status === 'no-ollama') {
    return (
      <div className="setup-ai">
        <h1>Set up the AI.</h1>
        <p>AI CAD uses Ollama, a free app that runs the AI privately on this computer.</p>
        <ol>
          <li><a href="https://ollama.com/download" target="_blank" rel="noreferrer">Download Ollama</a>, install it and open it.</li>
          <li>Come back here. This page notices by itself.</li>
        </ol>
        <p className="quiet">Or use Claude with an Anthropic API key, in <button className="link" onClick={onOpenSettings}>Settings</button>.</p>
      </div>
    )
  }
  const size = settings.model === RECOMMENDED_MODEL ? ' (6.6 GB)' : ''
  return (
    <div className="setup-ai">
      <h1>One more step.</h1>
      <p>Ollama is running. Now it needs the AI model, <b>{settings.model}</b>{size}. This happens once; after that it works offline.</p>
      {progress === null
        ? <div className="row"><button className="primary" onClick={install}>Download the model</button><button onClick={onOpenSettings}>Choose another</button></div>
        : <><progress value={progress} aria-label="Downloading the AI model" /><p className="quiet">{Math.round(progress * 100)}%. Keep AI CAD open until it finishes.</p></>}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
