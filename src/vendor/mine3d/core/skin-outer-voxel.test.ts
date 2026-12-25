import { expect, test } from 'bun:test'
import { BoxGeometry, type BufferGeometry } from 'three'
import { buildPartVoxels, partIsEmpty, partSpecs } from './skin-outer-voxel'

const TEX = 64
/** A skin with a full second layer: opaque and see-through texels mixed, some missing. */
function skin(seed: number, hole: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(TEX * TEX * 4)
  let x = seed
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = rnd() < hole ? 0 : rnd() < 0.2 ? 120 : 255
  }
  return d
}
type Face = { at: string; uv: string }
/** Every triangle by its corners: what is drawn, whatever the order of vertices in memory. */
function triangles(g: BufferGeometry | null): Face[] {
  if (!g) return []
  const p = g.attributes.position!, n = g.attributes.normal!, uv = g.attributes.uv!, ix = g.getIndex()!
  const out: Face[] = []
  for (let i = 0; i < ix.count; i += 3) {
    const v = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)]
    out.push({ at: v.map((k) => [p.getX(k), p.getY(k), p.getZ(k), n.getX(k), n.getY(k), n.getZ(k)].join()).join('|'), uv: v.map((k) => [uv.getX(k).toFixed(5), uv.getY(k).toFixed(5)].join()).join('|') })
  }
  return out
}

test('каждая видимая грань — грань куба из three на своём месте и со своим текселем', () => {
  const box = new BoxGeometry(1, 1, 1)
  const cube = triangles(box).map((t) => t.at)
  for (const slim of [false, true])
    for (const spec of partSpecs(slim))
      for (const [seed, hole] of [[7, 0], [11, 0.5], [13, 0.97]] as const) {
        const { solid, glass } = buildPartVoxels(skin(seed, hole), TEX, TEX, 1, spec)
        for (const g of [solid, glass])
          for (const t of triangles(g)) {
            const corners = t.at.split('|').map((c) => c.split(',').map(Number))
            // Куб стоит на полшаге сетки: сдвигаем в ноль и ищем такой же треугольник у настоящего.
            const c = [0, 1, 2].map((k) => {
              const vals = corners.map((q) => q[k]!)
              const lo = Math.min(...vals), hi = Math.max(...vals)
              return hi > lo ? (lo + hi) / 2 : lo - corners[0]![3 + k]! / 2
            })
            const home = corners.map((q) => [q[0]! - c[0]!, q[1]! - c[1]!, q[2]! - c[2]!, q[3], q[4], q[5]].join()).join('|')
            expect(cube).toContain(home)
          }
      }
})

test('внутренние грани не рисуются, а сплошная голова — ровно её поверхность', () => {
  const head = partSpecs(false)[0]!
  const all = new Uint8ClampedArray(TEX * TEX * 4).fill(255)
  const { solid, glass } = buildPartVoxels(all, TEX, TEX, 1, head)
  expect(glass).toBeNull()
  // Полая оболочка 8×8×8: снаружи 6 граней по 64, изнутри полости 6×6×6 — шесть по 36.
  expect(solid!.getIndex()!.count / 6).toBe(6 * 64 + 6 * 36)
})

test('стекло отдельно от плотного', () => {
  const d = new Uint8ClampedArray(TEX * TEX * 4)
  for (let i = 0; i < d.length; i += 4) d[i + 3] = 100
  const { solid, glass } = buildPartVoxels(d, TEX, TEX, 1, partSpecs(false)[1]!)
  expect(solid).toBeNull()
  expect(glass!.attributes.position!.count).toBeGreaterThan(0)
})

test('пустой второй слой не рисуется, а одна едва видная точка его возвращает', () => {
  for (const scale of [1, 2]) {
    const side = TEX * scale
    for (const slim of [false, true])
      for (const spec of partSpecs(slim)) {
        // Всё вокруг закрашено: чужой рисунок рядом с развёрткой не в счёт.
        const d = new Uint8ClampedArray(side * side * 4).fill(255)
        const { u, v, w, h, d: deep } = spec
        for (let y = v * scale; y < (v + deep + h) * scale; y++) for (let x = u * scale; x < (u + 2 * (w + deep)) * scale; x++) d[(y * side + x) * 4 + 3] = 0
        expect(partIsEmpty(d, side, scale, spec)).toBe(true)
        d[((v + deep + h) * scale - 1) * side * 4 + ((u + 1) * scale) * 4 + 3] = 1
        expect(partIsEmpty(d, side, scale, spec)).toBe(false)
      }
  }
})
