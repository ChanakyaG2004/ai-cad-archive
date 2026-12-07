import { strToU8, zipSync } from 'fflate'

export interface Mesh { vertices: number[]; triangles: number[] }
/** color: "#rrggbb", shown by slicers and used by multi-colour printers to choose a filament. */
export interface NamedMesh extends Mesh { name: string; color?: string }

/** The kernel meshes each face separately; slicers need triangles to share vertices. */
export function weldMesh(mesh: Mesh): Mesh {
  const ids = new Map<string, number>()
  const vertices: number[] = []
  const remap: number[] = []
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const p = [0, 1, 2].map((k) => Math.round(mesh.vertices[i + k] * 1e5) / 1e5 || 0)
    const key = p.join()
    let id = ids.get(key)
    if (id === undefined) {
      id = vertices.length / 3
      ids.set(key, id)
      vertices.push(...p)
    }
    remap.push(id)
  }
  const triangles: number[] = []
  for (let i = 0; i < mesh.triangles.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => remap[mesh.triangles[i + k]])
    if (a !== b && b !== c && a !== c) triangles.push(a, b, c)
  }
  return { vertices, triangles }
}

const escapeXml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function write3mf(meshes: NamedMesh[]): Uint8Array {
  // Each colour once, as a core-spec base material (id 1); objects say which one they are.
  const colors = [...new Set(meshes.flatMap((m) => (m.color ? [m.color.toUpperCase()] : [])))]
  const materials = colors.length
    ? `<basematerials id="1">${colors.map((c, i) => `<base name="Color ${i + 1}" displaycolor="${c}FF"/>`).join('')}</basematerials>`
    : ''
  const objects = meshes.map((m, i) => {
    const v: string[] = []
    for (let k = 0; k < m.vertices.length; k += 3) {
      v.push(`<vertex x="${m.vertices[k]}" y="${m.vertices[k + 1]}" z="${m.vertices[k + 2]}"/>`)
    }
    const t: string[] = []
    for (let k = 0; k < m.triangles.length; k += 3) {
      t.push(`<triangle v1="${m.triangles[k]}" v2="${m.triangles[k + 1]}" v3="${m.triangles[k + 2]}"/>`)
    }
    const material = m.color ? ` pid="1" pindex="${colors.indexOf(m.color.toUpperCase())}"` : ''
    return `<object id="${i + 2}" name="${escapeXml(m.name)}" type="model"${material}><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`
  })
  const items = meshes.map((_, i) => `<item objectid="${i + 2}"/>`)
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  return zipSync({
    '[Content_Types].xml': strToU8(
      xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
    ),
    '_rels/.rels': strToU8(
      xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
    ),
    '3D/3dmodel.model': strToU8(
      xml + `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${materials}${objects.join('')}</resources><build>${items.join('')}</build></model>`
    )
  })
}
