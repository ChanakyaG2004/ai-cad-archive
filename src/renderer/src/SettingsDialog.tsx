import { useEffect, useRef, useState } from 'react'
import type { Vec3 } from '../../shared/schema'
import { RECOMMENDED_MODEL, type Provider, type Settings } from '../../shared/types'
import type { Unit } from '../../shared/units'

export function SettingsDialog({ settings, onClose, onSaved }: { settings: Settings; onClose: () => void; onSaved: (s: Settings) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [unit, setUnit] = useState<Unit>(settings.unit)
  const [bed, setBed] = useState(settings.bed.map(String))
  const [autoBuild, setAutoBuild] = useState(settings.autoBuild)
  const [askQuestions, setAskQuestions] = useState(settings.askQuestions)
  const [provider, setProvider] = useState<Provider>(settings.provider)
  const [model, setModel] = useState(settings.model)
  const [models, setModels] = useState<string[] | null | undefined>(undefined)
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
    void window.cad.listModels().then(setModels)
  }, [])

  const save = async () => {
    const size = bed.map(Number)
    if (size.some((n) => !(n >= 10 && n <= 5000))) return setError('Print volume must be between 10 and 5000 mm on each side.')
    try {
      onSaved(await window.cad.saveSettings({ unit, bed: size as Vec3, autoBuild, askQuestions, provider, model, ...(apiKey.trim() ? { apiKey } : {}) }))
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?Error: /, '') : String(e))
    }
  }
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <h2>Settings</h2>
        <label>
          AI
          <select value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
            <option value="ollama">Ollama: free, runs on this computer</option>
            <option value="anthropic">Claude: paid, needs an API key</option>
          </select>
        </label>
        {provider === 'ollama' && <label>
          Ollama model
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {[...new Set([model, ...(models ?? [])])].map((m) => (
              <option key={m} value={m}>{m}{models && !models.includes(m) ? ' (not installed)' : ''}</option>
            ))}
          </select>
          <small>
            {models === null ? "Ollama isn't running. Open the Ollama app, then reopen Settings."
              : models && !models.includes(RECOMMENDED_MODEL) ? <>For the best results, run <code>ollama pull {RECOMMENDED_MODEL}</code> in Terminal.</>
              : `${RECOMMENDED_MODEL} is recommended. Smaller models make many more mistakes.`}
          </small>
        </label>}
        {provider === 'anthropic' && <label>
          Anthropic API key
          <input type="password" value={apiKey} autoComplete="off" onChange={(e) => setApiKey(e.target.value)}
            placeholder={settings.hasApiKey ? 'Saved. Paste a new key to replace it' : 'sk-ant-…'} />
          <small>Create one at console.anthropic.com. It's encrypted on this computer and sent only to Anthropic.</small>
        </label>}
        <fieldset>
          <legend>Print volume in mm</legend>
          <div className="row">
            {['Width', 'Depth', 'Height'].map((name, i) => (
              <input key={name} aria-label={name} inputMode="decimal" value={bed[i]} onChange={(e) => setBed(bed.map((b, k) => (k === i ? e.target.value : b)))} />
            ))}
          </div>
        </fieldset>
        <label>
          Show dimensions in
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            <option value="mm">Millimetres</option>
            <option value="in">Inches</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={autoBuild} onChange={(e) => setAutoBuild(e.target.checked)} />
          Build as soon as I stop talking
        </label>
        <label className="check">
          <input type="checkbox" checked={askQuestions} onChange={(e) => setAskQuestions(e.target.checked)} />
          Ask me when a request is too vague
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => ref.current?.close()}>Cancel</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </dialog>
  )
}
