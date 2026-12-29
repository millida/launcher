/** Пиксельные значки стажа PLUS / DIAMOND (1/3/6/12/24 месяца): сетка 32×32, знак Millida кладётся по официальному контуру. */
const LOGO =
  'M210.071 120.946H120.949V254.654H254.641L254.642 165.517H299.209V254.654H299.222V299.222H76.3809V120.946H76.3672V76.3774H210.071V120.946ZM210.071 210.084H165.503V165.516H210.071V210.084ZM299.209 120.947H254.656V165.515H210.088V120.947H254.641V76.3784H299.209V120.947Z'
const N = 32

interface Pal { a: string; L: string; D: string; DD: string; H: string; bg: string }
export const BADGE_PAL: Record<'PLUS' | 'DIAMOND', Pal> = {
  PLUS: { a: '#FFC531', L: '#ffe28a', D: '#b88a12', DD: '#5e4306', H: '#fff6c8', bg: '#23262d' },
  DIAMOND: { a: '#3FC6FF', L: '#a8dcfa', D: '#1f6fa8', DD: '#0b3558', H: '#e6f6ff', bg: '#23262d' },
}
export const BADGE_MONTHS = [1, 3, 6, 12, 24]

type Grid = (string | null)[][]
const grid = (): Grid => Array.from({ length: N }, () => Array<string | null>(N).fill(null))

let ctx: CanvasRenderingContext2D | null = null
let lp: Path2D | null = null
let mctx: CanvasRenderingContext2D | null = null
function init() {
  if (ctx) return
  ctx = document.createElement('canvas').getContext('2d')!
  lp = new Path2D(LOGO)
  const mc = document.createElement('canvas')
  mc.width = mc.height = 376
  mctx = mc.getContext('2d')!
}
const inMark = (u: number, v: number) => mctx!.isPointInPath(lp!, 76.37 + u * 222.85, 76.37 + v * 222.85)

function poly(g: Grid, pts: number[][], c: string) {
  init()
  ctx!.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx!.lineTo(x!, y!) : ctx!.moveTo(x!, y!)))
  ctx!.closePath()
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (ctx!.isPointInPath(x + 0.5, y + 0.5)) g[y]![x] = c
}
function mark(g: Grid, x0: number, y0: number, n: number, P: Pal) {
  init()
  const m: boolean[][] = []
  for (let y = 0; y < n; y++) {
    m[y] = []
    for (let x = 0; x < n; x++) m[y]![x] = inMark((x + 0.5) / n, (y + 0.5) / n)
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (m[y]![x]) {
        const up = y > 0 && m[y - 1]![x]
        const dn = y < n - 1 && m[y + 1]![x]
        const lf = x > 0 && m[y]![x - 1]
        const rt = x < n - 1 && m[y]![x + 1]
        g[y0 + y]![x0 + x] = !up || !lf ? P.L : !dn || !rt ? P.D : P.a
      }
}
function outline(g: Grid, c: string) {
  const o: number[][] = []
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      if (g[y]![x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !g[y! + dy!]?.[x! + dx!])) o.push([x, y])
  o.forEach(([x, y]) => (g[y!]![x!] = c))
}
function ring(g: Grid, P: Pal) {
  poly(g, [[4, 0], [28, 0], [28, 4], [32, 4], [32, 28], [28, 28], [28, 32], [4, 32], [4, 28], [0, 28], [0, 4], [4, 4]], P.D)
  poly(g, [[6, 2], [26, 2], [26, 4], [30, 4], [30, 26], [28, 26], [28, 30], [6, 30], [6, 28], [2, 28], [2, 6], [4, 6], [4, 4], [6, 4]], P.bg)
  for (let i = 4; i < 28; i++) { g[0]![i] = P.L; g[1]![i] = P.L; g[i]![0] = P.L; g[i]![1] = P.L }
}
function gem(g: Grid, P: Pal, cx: number, oy: number, s: number) {
  const T = ([x, y]: number[]) => [cx + (x! - 16) * s, oy + (y! - 7) * s]
  const f = (pts: number[][], c: string) => poly(g, pts.map(T), c)
  f([[8, 7], [24, 7], [29, 14], [16, 28], [3, 14]], P.a)
  f([[11, 7], [21, 7], [19, 12], [13, 12]], P.H)
  f([[8, 7], [11, 7], [13, 12], [3, 14]], P.L)
  f([[21, 7], [24, 7], [29, 14], [19, 12]], P.a)
  f([[3, 14], [13, 12], [16, 28]], P.a)
  f([[13, 12], [19, 12], [16, 28]], P.L)
  f([[19, 12], [29, 14], [16, 28]], P.D)
  f([[3, 14], [13, 12], [16, 14]], P.L)
}
function star(g: Grid, x: number, y: number, c: string) {
  ;[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { if (g[y + dy!]) g[y + dy!]![x + dx!] = c })
}
function art(k: number, P: Pal): Grid {
  const g = grid()
  if (k === 0) mark(g, 6, 6, 20, P)
  if (k === 1) { ring(g, P); mark(g, 8, 8, 16, P) }
  if (k === 2) { ring(g, P); mark(g, 8, 8, 16, P); star(g, 2, 2, P.H); star(g, 29, 2, P.H); star(g, 2, 29, P.H); star(g, 29, 29, P.H) }
  if (k === 3) {
    gem(g, P, 16, 3, 1)
    outline(g, P.DD)
    ;[[10, 9], [11, 9], [10, 10]].forEach(([x, y]) => (g[y!]![x!] = P.H))
    star(g, 26, 5, P.H)
  }
  if (k === 4) {
    gem(g, P, 16, 9, 0.75)
    outline(g, P.DD)
    poly(g, [[8, 9], [8, 3], [12, 7], [16, 1], [20, 7], [24, 3], [24, 9]], P.H)
    for (let x = 8; x < 24; x++) if (g[8]![x] === P.H) g[8]![x] = P.a
    for (const [x, y] of [[16, 5], [9, 7], [22, 7]]) g[y!]![x!] = P.D
    star(g, 4, 5, P.H); star(g, 28, 12, P.H); star(g, 27, 28, P.H); star(g, 5, 26, P.L)
  }
  return g
}

const cache = new Map<string, string>()
/** SVG-строка значка. `lock` — силуэт цветом (ещё не получен); `shine` — слои блика. */
export function badgeSvg(tier: 'PLUS' | 'DIAMOND', k: number, lock?: string): string {
  const key = tier + k + (lock ?? '')
  const hit = cache.get(key)
  if (hit) return hit
  const P = BADGE_PAL[tier]
  const g = art(k, P)
  let r = ''
  const sh = ['', '', '', '', '', '']
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const c = g[y]![x]
      if (!c) continue
      r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${lock || c}"/>`
      if (!lock) sh[Math.floor(((x + y) % 24) / 4)] += `<rect x="${x}" y="${y}" width="1" height="1"/>`
    }
  let sg = ''
  if (!lock && k >= 3) sh.forEach((h, j) => (sg += `<g class="pv-sh" style="animation-delay:${j * 0.25}s" fill="#fff">${h}</g>`))
  const out = `<svg viewBox="0 0 32 32" shape-rendering="crispEdges" aria-hidden="true">${r}${sg}</svg>`
  cache.set(key, out)
  return out
}
