import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, DoubleSide, type MeshStandardMaterialParameters } from 'three'
import { Canvas16, CLEAR, type RGBA, type Skin } from './paint'

/**
 * Лепка из брусков, как в Blockbench: у каждого бруска своя развёртка, точка картинки — единица модели.
 * Кости собираются в одну сетку на кость, картинка — одна на всю фигуру; свечение — отдельной картой.
 */
interface Brick {
  bone: string
  at: [number, number, number]
  size: [number, number, number]
  skin: Skin
  glow?: Skin
  turn?: [number, number, number]
  /** Сузить дальний по Y (или Z) конец: рог, шип, хвост. */
  taper?: number
}
const FACES = [
  { n: [1, 0, 0], u: 2, v: 1, c: [[1, 1, 1], [1, 1, 0], [1, 0, 0], [1, 0, 1]] },
  { n: [-1, 0, 0], u: 2, v: 1, c: [[0, 1, 0], [0, 1, 1], [0, 0, 1], [0, 0, 0]] },
  { n: [0, 1, 0], u: 0, v: 2, c: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] },
  { n: [0, -1, 0], u: 0, v: 2, c: [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]] },
  { n: [0, 0, 1], u: 0, v: 1, c: [[0, 1, 1], [1, 1, 1], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, -1], u: 0, v: 1, c: [[1, 1, 0], [0, 1, 0], [0, 0, 0], [1, 0, 0]] },
] as const

export class Sculpt {
  private readonly bricks: Brick[] = []
  private readonly sheets: { bone: string; at: [number, number, number]; w: number; h: number; axis: 'xz' | 'xy' | 'zy'; skin: Skin; glow?: Skin; turn?: [number, number, number] }[] = []
  private readonly bones: { name: string; parent: string | null; at: [number, number, number] }[] = []

  bone(name: string, parent: string | null, at: [number, number, number] = [0, 0, 0]) {
    this.bones.push({ name, parent, at })
    return this
  }
  /** Брусок: `at` — угол с наименьшими координатами относительно кости. */
  box(bone: string, at: [number, number, number], size: [number, number, number], skin: Skin, more: Partial<Brick> = {}) {
    this.bricks.push({ bone, at, size, skin, ...more })
    return this
  }
  /** Лист с вырезом: перепонка, перо, гребень. */
  sheet(bone: string, at: [number, number, number], w: number, h: number, axis: 'xz' | 'xy' | 'zy', skin: Skin, glow?: Skin, turn?: [number, number, number]) {
    this.sheets.push({ bone, at, w, h, axis, skin, glow, turn })
    return this
  }

  build(scale: number, mat: MeshStandardMaterialParameters = {}): { root: Group; bones: Record<string, Group>; mat: MeshStandardMaterial; dispose(): void } {
    // Раскладка граней по картинке: рядами, от высоких к низким.
    const rects: { w: number; h: number; x: number; y: number; paint: (x: number, y: number) => RGBA; glow?: (x: number, y: number) => RGBA }[] = []
    const faceOf = new Map<Brick, number[]>()
    for (const b of this.bricks) {
      const ids: number[] = []
      FACES.forEach((f, i) => {
        const w = Math.max(1, Math.round(b.size[f.u])), h = Math.max(1, Math.round(b.size[f.v]))
        ids.push(rects.length)
        rects.push({ w, h, x: 0, y: 0, paint: (x, y) => b.skin(x, y, w, h, i), glow: b.glow && ((x, y) => b.glow!(x, y, w, h, i)) })
      })
      faceOf.set(b, ids)
    }
    const sheetAt = this.sheets.map((s) => (rects.push({ w: s.w, h: s.h, x: 0, y: 0, paint: (x, y) => s.skin(x, y, s.w, s.h, 6), glow: s.glow && ((x, y) => s.glow!(x, y, s.w, s.h, 6)) }), rects.length - 1))
    const W = 512
    let x = 0, y = 0, row = 0
    for (const r of [...rects].sort((a, b) => b.h - a.h)) {
      if (x + r.w + 1 > W) (x = 0), (y += row + 1), (row = 0)
      ;(r.x = x), (r.y = y)
      x += r.w + 1
      row = Math.max(row, r.h)
    }
    const H = Math.max(16, 2 ** Math.ceil(Math.log2(y + row + 1)))
    const map = new Canvas16(W, H), glow = new Canvas16(W, H)
    for (const r of rects)
      for (let j = 0; j < r.h; j++)
        for (let i = 0; i < r.w; i++) {
          map.set(r.x + i, r.y + j, r.paint(i, j))
          glow.set(r.x + i, r.y + j, r.glow ? r.glow(i, j) : [0, 0, 0, 255])
        }
    const tMap = map.texture(), tGlow = glow.texture()
    const material = new MeshStandardMaterial({ map: tMap, emissiveMap: tGlow, emissive: 0xffffff, emissiveIntensity: 1, alphaTest: 0.5, roughness: 0.62, metalness: 0.05, side: DoubleSide, ...mat })

    const out: Record<string, Group> = {}
    const root = new Group()
    for (const b of this.bones) {
      const g = new Group()
      g.position.set(...b.at)
      ;(b.parent ? out[b.parent]! : root).add(g)
      out[b.name] = g
    }
    const parts = new Map<string, { pos: number[]; nor: number[]; uv: number[]; idx: number[] }>()
    const part = (n: string) => parts.get(n) ?? (parts.set(n, { pos: [], nor: [], uv: [], idx: [] }), parts.get(n)!)
    const m = new Matrix4(), t = new Matrix4(), rx = new Matrix4()
    const put = (p: ReturnType<typeof part>, c: number[][], n: readonly number[], r: (typeof rects)[number], mx: Matrix4) => {
      const base = p.pos.length / 3
      const e = mx.elements
      const uvs = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]
      c.forEach((v, i) => {
        p.pos.push(e[0]! * v[0]! + e[4]! * v[1]! + e[8]! * v[2]! + e[12]!, e[1]! * v[0]! + e[5]! * v[1]! + e[9]! * v[2]! + e[13]!, e[2]! * v[0]! + e[6]! * v[1]! + e[10]! * v[2]! + e[14]!)
        p.nor.push(e[0]! * n[0]! + e[4]! * n[1]! + e[8]! * n[2]!, e[1]! * n[0]! + e[5]! * n[1]! + e[9]! * n[2]!, e[2]! * n[0]! + e[6]! * n[1]! + e[10]! * n[2]!)
        p.uv.push(uvs[i]![0]! / W, 1 - uvs[i]![1]! / H)
      })
      p.idx.push(base, base + 3, base + 2, base, base + 2, base + 1)
    }
    const place = (at: readonly number[], size: readonly number[], turn?: [number, number, number]) => {
      m.identity()
      if (!turn) return m.makeTranslation(at[0]!, at[1]!, at[2]!)
      const c = [at[0]! + size[0]! / 2, at[1]! + size[1]! / 2, at[2]! + size[2]! / 2]
      m.makeTranslation(c[0]!, c[1]!, c[2]!)
      m.multiply(rx.makeRotationY(turn[1])).multiply(rx.makeRotationX(turn[0])).multiply(rx.makeRotationZ(turn[2]))
      return m.multiply(t.makeTranslation(-size[0]! / 2, -size[1]! / 2, -size[2]! / 2))
    }
    for (const b of this.bricks) {
      const mx = place(b.at, b.size, b.turn)
      const ids = faceOf.get(b)!
      const [sx, sy, sz] = b.size
      const k = b.taper ?? 1
      FACES.forEach((f, i) => {
        const c = f.c.map(([a, q, d]) => {
          const s = q ? k : 1
          return [sx / 2 + (a - 0.5) * sx * s, q * sy, sz / 2 + (d - 0.5) * sz * s]
        })
        put(part(b.bone), c, f.n, rects[ids[i]!]!, mx)
      })
    }
    this.sheets.forEach((s, i) => {
      const c = s.axis === 'xz' ? [[0, 0, 0], [s.w, 0, 0], [s.w, 0, s.h], [0, 0, s.h]] : s.axis === 'xy' ? [[0, s.h, 0], [s.w, s.h, 0], [s.w, 0, 0], [0, 0, 0]] : [[0, s.h, 0], [0, s.h, s.w], [0, 0, s.w], [0, 0, 0]]
      const size = s.axis === 'xz' ? [s.w, 0, s.h] : s.axis === 'xy' ? [s.w, s.h, 0] : [0, s.h, s.w]
      put(part(s.bone), c, s.axis === 'xz' ? [0, 1, 0] : s.axis === 'xy' ? [0, 0, 1] : [1, 0, 0], rects[sheetAt[i]!]!, place(s.at, size, s.turn))
    })
    const geos: BufferGeometry[] = []
    for (const [name, p] of parts) {
      const g = new BufferGeometry()
      g.setAttribute('position', new BufferAttribute(new Float32Array(p.pos), 3))
      g.setAttribute('normal', new BufferAttribute(new Float32Array(p.nor), 3))
      g.setAttribute('uv', new BufferAttribute(new Float32Array(p.uv), 2))
      g.setIndex(p.idx)
      geos.push(g)
      const mesh = new Mesh(g, material)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      out[name]!.add(mesh)
    }
    root.scale.setScalar(scale)
    return { root, bones: out, mat: material, dispose: () => (geos.forEach((g) => g.dispose()), tMap.dispose(), tGlow.dispose(), material.dispose()) }
  }
}
export { CLEAR }
