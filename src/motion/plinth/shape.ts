import { BufferGeometry, Float32BufferAttribute } from 'three'

/** Слой пьедестала: фигура из клеток, поднятая от `y0` до `y1`. */
export interface Tier {
  y0: number
  y1: number
  /** Есть ли здесь камень: середина клетки. */
  has(x: number, z: number): boolean
}

/** Клетка — точка скина героя: пьедестал из того же мира, что он сам. */
const CELL = 1
const REACH = 12

type V3 = readonly [number, number, number]

/**
 * Слои в одну сетку: только видимые грани. У каждой — место на грани (0…1) и четыре края: 1 — ребро наружу (ловит свет),
 * −1 — угол внутрь (темнеет), 0 — камень продолжается.
 */
export function carveTiers(tiers: readonly Tier[]): BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const at: number[] = []
  const rim: number[] = []
  const face = (o: V3, u: V3, v: V3, n: V3, r: readonly [number, number, number, number]) => {
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
      pos.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b)
      nor.push(...n)
      at.push(a * Math.hypot(...u), b * Math.hypot(...v), Math.hypot(...u), Math.hypot(...v))
      rim.push(...r)
    }
  }
  const c = CELL
  tiers.forEach((t, k) => {
    const has = (x: number, z: number) => t.has(x, z)
    const over = (x: number, z: number) => tiers.some((o, i) => i !== k && o.y0 <= t.y1 + 1e-3 && o.y1 > t.y1 + 1e-3 && o.has(x, z))
    const under = tiers.some((o, i) => i !== k && Math.abs(o.y1 - t.y0) < 1e-3)
    const above = (x: number, z: number) => tiers.some((o, i) => i !== k && Math.abs(o.y0 - t.y1) < 1e-3 && o.has(x, z))
    for (let i = -REACH; i < REACH; i++)
      for (let j = -REACH; j < REACH; j++) {
        const x = (i + 0.5) * c
        const z = (j + 0.5) * c
        if (!has(x, z)) continue
        const x0 = i * c
        const z0 = j * c
        if (!over(x, z)) {
          const side = (dx: number, dz: number) => (!has(x + dx, z + dz) ? 1 : over(x + dx, z + dz) ? -1 : 0)
          face([x0, t.y1, z0 + c], [c, 0, 0], [0, 0, -c], [0, 1, 0], [side(-c, 0), side(c, 0), side(0, c), side(0, -c)])
        }
        const low = under ? -1 : 0
        const wall = (dx: number, dz: number, o: V3, u: V3, n: V3) => {
          if (has(x + dx, z + dz)) return
          // Вдоль стены: дальше камня нет — ребро наружу, а упёрлись в выступ — угол внутрь.
          const [ax, az] = [Math.sign(u[0]) * c, Math.sign(u[2]) * c]
          const end = (s: number) => (has(x + dx + ax * s, z + dz + az * s) ? -1 : has(x + ax * s, z + az * s) ? 0 : 1)
          const top = above(x + dx, z + dz) ? -1 : above(x, z) ? 0 : 1
          face(o, u, [0, t.y1 - t.y0, 0], n, [end(-1), end(1), low, top])
        }
        wall(0, c, [x0, t.y0, z0 + c], [c, 0, 0], [0, 0, 1])
        wall(0, -c, [x0 + c, t.y0, z0], [-c, 0, 0], [0, 0, -1])
        wall(c, 0, [x0 + c, t.y0, z0 + c], [0, 0, -c], [1, 0, 0])
        wall(-c, 0, [x0, t.y0, z0], [0, 0, c], [-1, 0, 0])
      }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  g.setAttribute('at', new Float32BufferAttribute(at, 4))
  g.setAttribute('rim', new Float32BufferAttribute(rim, 4))
  return g
}

/** Круг из клеток, чуть квадратнее настоящего: спереди остаётся ровная стенка под номер. */
export const round = (rx: number, rz: number, p = 2.7) => (x: number, z: number) => Math.abs(x / rx) ** p + Math.abs(z / rz) ** p <= 1
/** Прямоугольник со ступенчатым срезом углов, как у кнопок Millida. */
export const slab = (w: number, d: number, cut: number) => (x: number, z: number) => Math.abs(x) < w && Math.abs(z) < d && Math.abs(x) + Math.abs(z) < w + d - cut
