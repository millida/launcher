import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three'

/** Меч нарисован здесь кодом: картинок и моделей не грузим. */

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
