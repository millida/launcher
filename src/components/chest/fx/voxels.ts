import { BufferAttribute, BufferGeometry, CanvasTexture, Color, NearestFilter, SRGBColorSpace, type Texture } from 'three'

/**
 * Предметы из кубиков: рубин и осколок (те же модели, что рисуют иконки валют, scripts/voxel-art)
 * и «спрайт с толщиной», как предмет Minecraft в руке, — для вещей без 3D-модели.
 */
export type Vox = [number, number, number, string]

/** Свет граней запечён в цвет, как в Minecraft: верх светлый, бока темнее, низ тёмный. */
const FACES: { n: [number, number, number]; k: number; c: [number, number, number][] }[] = [
  { n: [0, 1, 0], k: 1, c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], k: 0.5, c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], k: 0.86, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], k: 0.86, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
  { n: [1, 0, 0], k: 0.68, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], k: 0.68, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
]

/** Сетка из кубиков без внутренних граней, по центру в нуле. `size` — сторона кубика. */
export function voxGeometry(list: Vox[], size = 1): BufferGeometry {
  const key = (x: number, y: number, z: number) => x + ',' + y + ',' + z
  const solid = new Map(list.map((v) => [key(v[0], v[1], v[2]), v]))
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const color = new Color()
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const [x, y, z] of solid.values()) [x, y, z].forEach((v, i) => ((lo[i] = Math.min(lo[i]!, v)), (hi[i] = Math.max(hi[i]!, v + 1))))
  const mid = lo.map((v, i) => (v + hi[i]!) / 2)
  for (const [x, y, z, hex] of solid.values()) {
    color.set(hex)
    for (const f of FACES) {
      if (solid.has(key(x + f.n[0], y + f.n[1], z + f.n[2]))) continue
      const at = pos.length / 3
      for (const c of f.c) {
        pos.push((x + c[0] - mid[0]!) * size, (y + c[1] - mid[1]!) * size, (z + c[2] - mid[2]!) * size)
        nor.push(...f.n)
        col.push(color.r * f.k, color.g * f.k, color.b * f.k)
      }
      idx.push(at, at + 1, at + 2, at, at + 2, at + 3)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  return g
}

/** Единичный куб с запечённым светом граней: кубики взрыва и блоки комнаты. `uv` — для текстуры блока. */
export function shadedCube(): BufferGeometry {
  const g = voxGeometry([[0, 0, 0, '#ffffff']])
  const uv: number[] = []
  for (let i = 0; i < 6; i++) uv.push(0, 0, 1, 0, 1, 1, 0, 1)
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  return g
}

const RUBY = { table: '#ff9aa8', crownA: '#ff5a72', crownB: '#e02c4a', girdle: '#b3183a', pav: ['#d3223f', '#a3142f', '#c01b38', '#86102b'], tip: '#5a0a1c', hi: '#ffe8ec' }

/** Огранённый камень: площадка сверху, корона, пояс и конус вниз; грани — по восьми секторам. Профиль — радиус снизу вверх. */
export function rubyVox(profile = [0, 1, 2, 3, 4, 5, 6, 6, 5, 4], shine = true): Vox[] {
  const p = RUBY
  const out: Vox[] = []
  const top = profile.length - 1
  const girdle = profile.lastIndexOf(Math.max(...profile))
  profile.forEach((r, y) => {
    for (let x = -r; x <= r; x++)
      for (let z = -r; z <= r; z++) {
        if (Math.abs(x) + Math.abs(z) > r + Math.floor(r / 2)) continue
        const side = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8 + 0.5) % 8
        const c =
          y === top ? (Math.abs(x) + Math.abs(z) < r ? p.table : p.crownA)
          : y > girdle ? (side % 2 ? p.crownA : p.crownB)
          : y === girdle ? p.girdle
          : y === 0 ? p.tip
          : p.pav[side % 4]!
        out.push([x, y, z, c])
      }
  })
  if (shine) out.push([-2, top, 1, p.hi], [-1, top, 0, p.hi], [-2, top, 0, p.hi], [-4, top - 1, 2, p.hi], [-3, top - 1, 3, p.hi])
  return out
}

const SHARD = { hi: '#e2f4ff', a: '#7fd0ff', b: '#3fb0ff', c: '#2287e0', d: '#145a9e', e: '#0c3a6a' }

/** Друза осколков: высокий кристалл и три младших вокруг. `small` — один кристалл для фонтана. */
export function shardVox(small = false): Vox[] {
  const p = SHARD
  const out: Vox[] = []
  const grow = (cx: number, cz: number, h: number, R: number) => {
    for (let y = 0; y <= h; y++) {
      const r = Math.min(R, Math.floor((h - y) / 1.6))
      for (let x = -r; x <= r; x++)
        for (let z = -r; z <= r; z++) {
          if (Math.abs(x) + Math.abs(z) > r + (r > 1 ? 1 : 0)) continue
          const tip = y > h - R * 2
          const c = y < 2 ? p.e : tip ? (x < 0 || z > 0 ? p.hi : p.b) : x < 0 ? p.a : x === 0 ? p.b : z > 0 ? p.c : p.d
          out.push([cx + x, y, cz + z, c])
        }
    }
  }
  grow(0, 0, small ? 8 : 16, small ? 1 : 2)
  if (!small) {
    grow(-4, 1, 9, 1)
    grow(4, 0, 11, 1)
    grow(1, 4, 6, 1)
    grow(-1, -4, 8, 1)
  }
  return out
}

/** Блок с рамкой — вещь, у которой не доехали ни модель, ни картинка. */
export function blockVox(tone: string, n = 8): Vox[] {
  const rim = '#' + new Color(tone).multiplyScalar(0.4).getHexString()
  const out: Vox[] = []
  const end = (v: number) => (v === 0 || v === n - 1 ? 1 : 0)
  for (let x = 0; x < n; x++)
    for (let y = 0; y < n; y++)
      for (let z = 0; z < n; z++) {
        const edges = end(x) + end(y) + end(z)
        if (edges) out.push([x, y, z, edges > 1 ? rim : tone])
      }
  return out
}

/** Картинка → предмет толщиной в кубик: сетка n×n, прозрачное выброшено. Пусто — null. */
export function spriteVox(img: CanvasImageSource & { width: number; height: number }, n = 34, recolor?: (px: Uint8ClampedArray) => void): Vox[] | null {
  const c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return null
  const k = Math.min(n / img.width, n / img.height)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, (n - img.width * k) / 2, (n - img.height * k) / 2, img.width * k, img.height * k)
  const d = g.getImageData(0, 0, n, n).data
  recolor?.(d)
  const out: Vox[] = []
  const hex = (v: number) => v.toString(16).padStart(2, '0')
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4
      if (d[i + 3]! < 110) continue
      const rgb = '#' + hex(d[i]!) + hex(d[i + 1]!) + hex(d[i + 2]!)
      out.push([x, n - 1 - y, 0, rgb], [x, n - 1 - y, 1, rgb])
    }
  return out.length ? out : null
}

/** Текстура точками: рисуем сами, файлов нет. */
export function pixelTexture(w: number, h: number, paint: (x: number, y: number) => [number, number, number, number]): Texture {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, gr, b, a] = paint(x, y)
      g.fillStyle = `rgba(${r},${gr},${b},${a})`
      g.fillRect(x, y, 1, 1)
    }
  const t = new CanvasTexture(c)
  t.magFilter = NearestFilter
  t.minFilter = NearestFilter
  t.generateMipmaps = false
  t.colorSpace = SRGBColorSpace
  return t
}
