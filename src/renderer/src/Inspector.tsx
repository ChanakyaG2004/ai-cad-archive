import { useEffect, useState } from 'react'
import { printWarnings, sizeOf } from '../../shared/printability'
import type { Part, Shape } from '../../shared/schema'
import type { AppState, Settings } from '../../shared/types'
import { formatLength, parseLength, type Unit } from '../../shared/units'

const LABELS: Record<string, string> = {
  x: 'Width (X)', y: 'Depth (Y)', z: 'Height (Z)', d: 'Diameter', h: 'Height', d1: 'Bottom diameter', d2: 'Top diameter',
  sides: 'Sides', across: 'Across flats', u: 'Offset across', v: 'Offset up', depth: 'Hole depth', radius: 'Radius', size: 'Size',
  topX: 'Top width', topY: 'Top depth', thickness: 'Wall', t: 'Wall', nx: 'Columns', ny: 'Rows', dx: 'Column spacing', dy: 'Row spacing', count: 'Copies', circleD: 'Circle diameter',
  at: 'Position', rotate: 'Rotation', position: 'Position', offset: 'Offset', counterbore: 'Counterbore', countersink: 'Countersink'
}
const NOT_LENGTHS = new Set(['sides', 'nx', 'ny', 'count', 'rotate'])
const SHAPE_NAMES: Record<Shape['kind'], string> = {
  box: 'Box', cylinder: 'Cylinder', cone: 'Cone', sphere: 'Sphere', prism: 'Prism', gable: 'Pitched roof', taper: 'Tapered block', wedge: 'Ramp', dome: 'Dome', arch: 'Arch', angle: 'Angle', channel: 'Channel', extrude: 'Extruded outline', revolve: 'Revolved outline'
}

type Path = (string | number)[]
interface Field { path: Path; label: string; value: number; isLength: boolean }

/** Every plain number in a feature becomes an editable field. Outlines are edited by asking. */
function fieldsOf(node: unknown, path: Path = [], label = '', key = ''): Field[] {
  if (typeof node === 'number') return [{ path, label: label.trim(), value: node, isLength: !NOT_LENGTHS.has(key) }]
  if (Array.isArray(node)) {
    if (key === 'points') return []
    if (['at', 'rotate', 'offset'].includes(key) && node.every((n) => n === 0)) return []
    return node.flatMap((v, i) => fieldsOf(v, [...path, i], `${label} ${'XYZ'[i]}`, key))
  }
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => {
      const nested = v && typeof v === 'object' && !Array.isArray(v)
      const own = LABELS[k] ?? (nested ? '' : k)
      const prefix = key === 'counterbore' || key === 'countersink' ? `${LABELS[key]} ${own.toLowerCase()}` : own
      return fieldsOf(v, [...path, k], nested ? '' : prefix, k)
    })
  }
  return []
}

function setAt<T>(node: T, [head, ...rest]: Path, value: unknown): T {
  const copy: any = Array.isArray(node) ? [...node] : { ...node }
  copy[head] = rest.length ? setAt(copy[head], rest, value) : value
  return copy
}

function NumberField({ field, unit, disabled, commit }: { field: Field; unit: Unit; disabled: boolean; commit: (v: number) => Promise<boolean> }) {
  const shown = field.isLength ? formatLength(field.value, unit) : String(field.value)
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  useEffect(() => { setText(shown); setBad(false) }, [shown])

  const apply = async () => {
    if (text.trim() === shown) return setBad(false)
    const value = field.isLength ? parseLength(text, unit) : text.trim() && Number.isFinite(Number(text)) ? Number(text) : null
    if (value === null) return setBad(true)
    setBad(!(await commit(value)))
  }
  return (
    <label className="field">
      <span>{field.label}</span>
      <input
        value={text} disabled={disabled} aria-invalid={bad} spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void apply()
          if (e.key === 'Escape') { setText(shown); setBad(false) }
        }}
      />
      <i>{field.isLength ? unit : field.path.includes('rotate') ? '°' : ''}</i>
    </label>
  )
}

interface Props {
  state: AppState
  settings: Settings
  selected: Part | undefined
  onSelect: (id: string | null) => void
  onError: (message: string) => void
}

export function Inspector({ state, settings, selected, onSelect, onError }: Props) {
  const { unit } = settings
  const warnings = printWarnings(state.doc, state.built, settings.bed)
  const built = state.built.find((b) => b.id === selected?.id)

  const put = async (part: Part) => {
    const r = await window.cad.putPart(part)
    if (!r.ok) onError(r.error)
    return r.ok
  }
  const remove = async (id: string) => {
    const r = await window.cad.deletePart(id)
    if (!r.ok) onError(r.error)
  }
  const group = (root: Path, node: unknown) => fieldsOf(node).map((f) => (
    <NumberField
      key={`${selected!.id}/${[...root, ...f.path].join('.')}`} field={f} unit={unit} disabled={state.busy}
      commit={(v) => put(setAt(selected!, [...root, ...f.path], v))}
    />
  ))
  const targetName = selected && selected.placement.mode !== 'at'
    ? state.doc.parts.find((p) => p.id === (selected.placement as { target: string }).target)?.name : undefined

  return (
    <aside className="inspector">
      <h2>Parts</h2>
      {state.doc.parts.length === 0 && <p className="quiet">Nothing here yet.</p>}
      <ul className="parts">
        {state.doc.parts.map((p) => {
          const warned = warnings.some((w) => w.partId === p.id)
          return (
            <li key={p.id}>
              <button aria-pressed={p.id === selected?.id} onClick={() => onSelect(p.id === selected?.id ? null : p.id)}>
                <span>{p.name}</span>
                {warned && <em title="Has a printing problem">!</em>}
              </button>
            </li>
          )
        })}
      </ul>

      {warnings.length > 0 && (
        <div className="warnings">{warnings.map((w, i) => <p key={i}>{w.message}</p>)}</div>
      )}

      {selected && built && (
        <section className="details">
          <h2>{selected.name}</h2>
          <p className="measure">
            {sizeOf(built).map((s) => formatLength(Math.round(s * 1000) / 1000, unit)).join(' × ')} {unit}
            <span>{(built.volume / 1000).toFixed(built.volume < 10_000 ? 2 : 1)} cm³</span>
          </p>

          <h3>{SHAPE_NAMES[selected.base.kind]}</h3>
          {'points' in selected.base && <p className="quiet">{selected.base.points.length}-point outline</p>}
          {group(['base'], selected.base)}

          {selected.features.map((f, i) => (
            <div key={i} className="feature">
              <h3>
                {'shape' in f ? `${f.type === 'add' ? 'Added' : 'Cut'} ${SHAPE_NAMES[f.shape.kind].toLowerCase()}`
                  : f.type === 'hole' ? `Hole in ${f.face}`
                  : f.type === 'shell' ? `Hollow, open ${f.open}`
                  : `${f.type === 'fillet' ? 'Rounded' : 'Chamfered'} ${f.edges} edges`}
                <button
                  className="link" disabled={state.busy}
                  onClick={() => put({ ...selected, features: selected.features.filter((_, k) => k !== i) })}
                >Remove</button>
              </h3>
              {group(['features', i], f)}
            </div>
          ))}

          <h3>Placement</h3>
          {selected.placement.mode === 'against' && <p className="quiet">Touching the {selected.placement.side} of {targetName}</p>}
          {(() => {
            const p = selected.placement
            if (p.mode === 'face') {
              return <p className="quiet">{selected.cut ? 'Cut into' : 'Attached to'} the {p.sides.join(', ')} of {targetName}{p.at.length * p.sides.length > 1 ? `, ${p.at.length * p.sides.length} places` : ''}</p>
            }
            const key = p.mode === 'at' ? 'position' : 'offset'
            const values = p.mode === 'at' ? p.position : p.offset
            return values.map((value, i) => (
              <NumberField
                key={`${selected.id}/${key}${i}`} unit={unit} disabled={state.busy}
                field={{ path: [i], label: `${LABELS[key]} ${'XYZ'[i]}`, value, isLength: true }}
                commit={(v) => put(setAt(selected, ['placement', key, i], v))}
              />
            ))
          })()}

          <div className="actions">
            <button disabled={state.busy} onClick={() => window.cad.exportModel('stl', [selected.id]).then((r) => { if (!r.ok) onError(r.error) })}>Export this part</button>
            <button className="danger" disabled={state.busy} onClick={() => remove(selected.id)}>Delete</button>
          </div>
        </section>
      )}
    </aside>
  )
}
