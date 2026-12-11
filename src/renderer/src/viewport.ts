import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { gridFor, type Grid } from '../../shared/grid'
import type { Vec3 } from '../../shared/schema'
import type { BuiltPart } from '../../shared/types'

export type View = 'iso' | 'top' | 'front' | 'right'

const PART_COLORS = [0x8fa9b8, 0xb9a98a, 0x93ab93, 0xb09aae, 0xa8adb3]
const VIEW_DIR: Record<View, Vec3> = { iso: [0.75, -1.1, 0.8], top: [0, -0.0001, 1], front: [0, -1, 0], right: [1, 0, 0] }

interface Entry { source: BuiltPart; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; edges: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> }

export class Viewport {
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 10_000)
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  private controls: OrbitControls
  private entries = new Map<string, Entry>()
  private bedGroup = new THREE.Group()
  private bed: Vec3 = [256, 256, 256]
  private grid: Grid = gridFor(this.bed, [])
  private selected: string | null = null
  private dark = matchMedia('(prefers-color-scheme: dark)')
  private frame = 0
  private observer: ResizeObserver
  private down = { x: 0, y: 0 }

  constructor(private host: HTMLElement, private onSelect: (id: string | null) => void) {
    this.camera.up.set(0, 0, 1)
    this.renderer.setPixelRatio(devicePixelRatio)
    host.append(this.renderer.domElement)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f94, 2.1))
    // Lights ride with the camera so the side you're looking at is always readable.
    const key = new THREE.DirectionalLight(0xffffff, 2)
    key.position.set(-0.6, 1, 0.8)
    this.camera.add(key, key.target)
    this.scene.add(this.camera, this.bedGroup)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.zoomToCursor = true
    this.controls.addEventListener('change', this.render)

    const canvas = this.renderer.domElement
    canvas.addEventListener('pointerdown', this.pointerDown)
    canvas.addEventListener('pointerup', this.pointerUp)
    this.dark.addEventListener('change', this.theme)
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(host)
    this.resize()
    this.theme()
    this.look('iso')
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.dark.removeEventListener('change', this.theme)
    this.controls.dispose()
    this.setParts([])
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private render = () => {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      const distance = this.camera.position.distanceTo(this.controls.target)
      this.camera.near = Math.max(0.05, distance / 500)
      this.camera.far = distance * 20 + 5000
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)
    })
  }

  private resize = () => {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.render()
  }

  private theme = () => {
    this.drawBed()
    this.paint()
  }

  setBed(bed: Vec3) {
    if (bed.join() === this.bed.join()) return
    this.bed = bed
    this.grid = gridFor(bed, [...this.entries.values()].map((e) => e.source))
    this.drawBed()
    if (!this.entries.size) this.fit()
  }

  private drawBed() {
    for (const child of [...this.bedGroup.children] as THREE.LineSegments[]) {
      child.geometry.dispose()
      ;(child.material as THREE.Material).dispose()
      this.bedGroup.remove(child)
    }
    const { width: w, depth: d, step } = this.grid
    const lines = (points: number[], opacity: number) => {
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      const color = this.dark.matches ? 0xc9d2d8 : 0x3d474e
      this.bedGroup.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })))
    }
    const grid = (step: number, skip: number) => {
      const p: number[] = []
      for (let i = -Math.floor(w / 2 / step); i <= w / 2 / step; i++) if (i % skip) p.push(i * step, -d / 2, 0, i * step, d / 2, 0)
      for (let i = -Math.floor(d / 2 / step); i <= d / 2 / step; i++) if (i % skip) p.push(-w / 2, i * step, 0, w / 2, i * step, 0)
      return p
    }
    lines(grid(step, 5), 0.1)
    lines(grid(step * 5, Infinity).concat([0, -d / 2, 0, 0, d / 2, 0, -w / 2, 0, 0, w / 2, 0, 0]), 0.24)
    const outline = (x: number, y: number) => [-x, -y, 0, x, -y, 0, x, -y, 0, x, y, 0, x, y, 0, -x, y, 0, -x, y, 0, -x, -y, 0]
    lines(outline(this.bed[0] / 2, this.bed[1] / 2), 0.75)
    if (w > this.bed[0] || d > this.bed[1]) lines(outline(w / 2, d / 2), 0.24)
    // Just below z = 0 so it never fights with the bottom of a part.
    this.bedGroup.position.z = -0.05
    this.render()
  }

  private colors: Record<string, string> = {}

  setParts(parts: BuiltPart[], colors: Record<string, string> = {}) {
    this.colors = colors
    const keep = new Set(parts.map((p) => p.id))
    for (const [id, entry] of this.entries) if (!keep.has(id)) this.remove(id, entry)
    for (const part of parts) {
      const existing = this.entries.get(part.id)
      if (existing) this.remove(part.id, existing)
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
      geometry.setIndex(new THREE.BufferAttribute(part.indices, 1))
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
      }))
      mesh.userData.id = part.id
      const edges = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(part.edges, 3)),
        new THREE.LineBasicMaterial()
      )
      this.scene.add(mesh, edges)
      this.entries.set(part.id, { source: part, mesh, edges })
    }
    const grid = gridFor(this.bed, parts)
    if (JSON.stringify(grid) !== JSON.stringify(this.grid)) {
      this.grid = grid
      this.drawBed()
    }
    this.paint(parts.map((p) => p.id))
  }

  private remove(id: string, { mesh, edges }: Entry) {
    for (const o of [mesh, edges]) {
      this.scene.remove(o)
      o.geometry.dispose()
      o.material.dispose()
    }
    this.entries.delete(id)
  }

  select(id: string | null) {
    this.selected = id
    this.paint()
  }

  private paint(order = [...this.entries.keys()]) {
    order.forEach((id, i) => {
      const entry = this.entries.get(id)!
      const on = id === this.selected
      if (!on && this.colors[id]) entry.mesh.material.color.set(this.colors[id])
      else entry.mesh.material.color.setHex(on ? 0xf08a4b : PART_COLORS[i % PART_COLORS.length])
      entry.edges.material.color.setHex(on ? 0x7a2e05 : this.dark.matches ? 0x14181b : 0x2b3338)
    })
    this.render()
  }

  private contentBox(): THREE.Box3 {
    const box = new THREE.Box3()
    for (const { source } of this.entries.values()) {
      box.expandByPoint(new THREE.Vector3(...source.bounds.min)).expandByPoint(new THREE.Vector3(...source.bounds.max))
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-this.bed[0] / 2, -this.bed[1] / 2, 0), new THREE.Vector3(this.bed[0] / 2, this.bed[1] / 2, 10))
    return box
  }

  /** Is any of the model outside the current view? Used to refit only when needed. */
  needsFit(): boolean {
    if (!this.entries.size) return false
    this.camera.updateMatrixWorld()
    const { min, max } = this.contentBox()
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).project(this.camera)
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1) return true
    }
    const radius = min.distanceTo(max) / 2
    return radius / this.camera.position.distanceTo(this.controls.target) < 0.04
  }

  look(view: View) {
    this.fit(new THREE.Vector3(...VIEW_DIR[view]))
  }

  fit(direction = this.camera.position.clone().sub(this.controls.target)) {
    const sphere = this.contentBox().getBoundingSphere(new THREE.Sphere())
    const half = THREE.MathUtils.degToRad(this.camera.fov / 2)
    const limiting = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect))
    this.controls.target.copy(sphere.center)
    this.camera.position.copy(sphere.center).addScaledVector(direction.normalize(), (Math.max(sphere.radius, 2) / Math.sin(limiting)) * 1.08)
    this.controls.update()
    this.render()
  }

  private pointerDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY }
  }

  private pointerUp = (e: PointerEvent) => {
    // A drag orbits; only a still click selects.
    if (e.button !== 0 || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return
    const r = this.renderer.domElement.getBoundingClientRect()
    const point = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(point, this.camera)
    const hit = ray.intersectObjects([...this.entries.values()].map((x) => x.mesh))[0]
    this.onSelect(hit ? (hit.object.userData.id as string) : null)
  }
}
