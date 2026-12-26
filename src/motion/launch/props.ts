import { BoxGeometry, BufferGeometry, CanvasTexture, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three'
import { BLOCK, BLOCKS, lay, type Scene } from './steps'

/** Меч и портал нарисованы здесь кодом: картинок и моделей не грузим. */

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  // Цвет вершин three ждёт в линейном пространстве.
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2)) as [number, number, number]
}

/** Сторона куба → нормаль, два ребра и яркость: сверху свет, снизу тень, как на блоках игры. */
const SIDES: Array<{ n: [number, number, number]; u: [number, number, number]; v: [number, number, number]; lit: number }> = [
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], lit: 1 },
  { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0], lit: 0.8 },
  { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], lit: 0.7 },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], lit: 0.7 },
  { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], lit: 1.15 },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], lit: 0.5 },
]

const SWORD = [
  '...a...',
  '..aab..',
  ...Array<string>(12).fill('..abc..'),
  'gG.b.Gg',
  'GgGgGgG',
  '..GgG..',
  '...h...',
  '...H...',
  '...h...',
  '...H...',
  '..GgG..',
]
const PAINT: Record<string, string> = { a: '#f4fff8', b: '#c6e6d4', c: '#86b8a0', g: '#46e08a', G: '#1d9c58', h: '#7a4d2b', H: '#5a3720' }

/** Пиксельная картинка, вытянутая в толщину; сторон, которых не видно за соседом, нет. */
export function voxels(rows: string[], paint: Record<string, string>, px: number, thick: number, originRow: number): BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const at = (x: number, y: number) => rows[y]?.[x] ?? '.'
  const half = (rows[0]!.length - 1) / 2
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = paint[row[x]!]
      if (!c) continue
      const base = rgb(c)
      const o = [(x - half) * px, (originRow - y) * px, 0]
      const size = [px / 2, px / 2, thick / 2]
      for (const s of SIDES) {
        if (s.n[2] === 0 && at(x + s.n[0], y - s.n[1]) !== '.') continue
        const first = pos.length / 3
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          for (let k = 0; k < 3; k++) pos.push(o[k]! + (s.n[k]! + s.u[k]! * a + s.v[k]! * b) * size[k]!)
          col.push(...base.map((v) => Math.min(1, v * s.lit)))
        }
        idx.push(first, first + 1, first + 2, first, first + 2, first + 3)
      }
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

export function makeSword(): Mesh {
  // Рукоять — в начале координат: за неё меч держит кулак.
  const mesh = new Mesh(voxels(SWORD, PAINT, 1.15, 1.7, 18), new MeshBasicMaterial({ vertexColors: true }))
  mesh.visible = false
  return mesh
}

function pixels(w: number, h: number, colour: (x: number, y: number) => string): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')!
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      g.fillStyle = colour(x, y)
      g.fillRect(x, y, 1, 1)
    }
  const t = new CanvasTexture(canvas)
  t.magFilter = t.minFilter = NearestFilter
  t.generateMipmaps = false
  t.colorSpace = SRGBColorSpace
  return t
}

/** Постоянный «случай»: рисунок блока одинаков при каждом запуске. */
const noise = (x: number, y: number, k: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453
  return v - Math.floor(v)
}

const STONE = ['#120c1c', '#1c1430', '#2a1d47', '#3d2b63']
const PORTAL = ['#4a1794', '#6a26c8', '#8b3fe8', '#b377ff']
const FRAMES = 4
const PW = 16
const PH = 24

/** Ряды: низ слева направо, стойки парами снизу вверх, верх — последним. */
const PLACES: Array<[number, number]> = [
  [0, 0], [1, 0], [2, 0], [3, 0],
  [0, 1], [3, 1], [0, 2], [3, 2], [0, 3], [3, 3],
  [0, 4], [1, 4], [2, 4], [3, 4],
]

export class Portal {
  readonly frame: InstancedMesh
  readonly pane: Mesh
  private readonly film: CanvasTexture
  private readonly m = new Matrix4()
  private readonly p = new Vector3()
  private readonly q = new Quaternion()
  private readonly s = new Vector3()
  private shot = -1

  constructor() {
    const box = new BoxGeometry(BLOCK, BLOCK, BLOCK)
    const shade: number[] = []
    // Порядок граней BoxGeometry: +x −x +y −y +z −z.
    for (const lit of [0.62, 0.62, 1, 0.4, 0.86, 0.5]) for (let i = 0; i < 4; i++) shade.push(lit, lit, lit)
    box.setAttribute('color', new Float32BufferAttribute(shade, 3))
    const stone = pixels(16, 16, (x, y) => {
      if (x === 0 || y === 0) return STONE[2]!
      if (x === 15 || y === 15) return STONE[0]!
      const n = noise(x >> 1, y >> 1, 3)
      return STONE[n > 0.86 ? 3 : n > 0.5 ? 2 : n > 0.2 ? 1 : 0]!
    })
    this.frame = new InstancedMesh(box, new MeshBasicMaterial({ map: stone, vertexColors: true }), BLOCKS)
    this.frame.frustumCulled = false
    this.film = pixels(PW, PH * FRAMES, (x, y) => {
      const f = Math.floor(y / PH)
      const row = y % PH
      const a = (x + 0.5) / PW - 0.5
      const b = (row + 0.5) / PH - 0.5
      // Завиток: полосы спирали сдвигаются на четверть за кадр.
      const spin = Math.atan2(b * 1.5, a) / (Math.PI * 2) + Math.hypot(a, b * 1.5) * 2.4 - f / FRAMES
      const n = (spin - Math.floor(spin)) * 0.8 + noise(x, row, 9) * 0.2
      return PORTAL[Math.min(3, Math.floor(n * 4))]!
    })
    this.film.repeat.set(1, 1 / FRAMES)
    this.pane = new Mesh(new PlaneGeometry(BLOCK * 2, BLOCK * 3), new MeshBasicMaterial({ map: this.film }))
    this.pane.visible = false
    this.frame.visible = false
  }

  draw(s: Scene, clock: number): void {
    let any = false
    PLACES.forEach(([x, y], i) => {
      const { size, up } = lay(s, i)
      any ||= size > 0
      this.p.set((x - 1.5) * BLOCK, (y + 0.5) * BLOCK + up, 0)
      this.m.compose(this.p, this.q, this.s.setScalar(size))
      this.frame.setMatrixAt(i, this.m)
    })
    this.frame.visible = any
    this.frame.instanceMatrix.needsUpdate = true
    this.pane.visible = s.lit > 0
    // Открывается от середины пиксельными шагами.
    this.pane.scale.x = Math.max(0.001, Math.ceil(s.lit * 8) / 8)
    const shot = Math.floor(clock * 7) % FRAMES
    if (shot !== this.shot) {
      this.shot = shot
      this.film.offset.y = shot / FRAMES
    }
  }

  dispose(): void {
    for (const mesh of [this.frame, this.pane]) {
      mesh.geometry.dispose()
      const m = mesh.material as MeshBasicMaterial
      m.map?.dispose()
      m.dispose()
    }
    this.frame.dispose()
  }
}
