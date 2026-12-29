/**
 * Новогодняя ночь за окном: деревня в снегу и салют на холсте крупными точками. Только рисунок, без React и сети;
 * ничего не берёт из остального лаунчера, поэтому окно можно перенести в другую версию одной папкой.
 */
export type Rnd = () => number

/** Цвет вспышки: яркая, обычная, гаснет. Прозрачности нет: точка темнеет ступенями, как в игре. */
export type Shades = readonly [string, string, string]
export const COLORS: readonly Shades[] = [
  ['#fff4c2', '#ffc531', '#8a5a12'],
  ['#ffd9de', '#ff4b5f', '#7d1a2b'],
  ['#d8ffe1', '#45d96b', '#176a3a'],
  ['#d6f0ff', '#4db4ff', '#1b4f91'],
  ['#f3dcff', '#b86bff', '#54248c'],
]
export const KINDS = ['ball', 'ring', 'willow', 'star'] as const
export type Kind = (typeof KINDS)[number] | 'year'

export interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  /** Прожито и отпущено, с. */
  age: number
  life: number
  fall: number
  drag: number
  c: Shades
  /** У цифр года: место, куда точка прилетает и где висит. */
  tx?: number
  ty?: number
}

const DIGITS: Record<string, readonly string[]> = {
  '2': ['####', '...#', '...#', '####', '#...', '#...', '####'],
  '0': ['####', '#..#', '#..#', '#..#', '#..#', '#..#', '####'],
  '7': ['####', '...#', '...#', '..#.', '..#.', '.#..', '.#..'],
}
/** Точки надписи вокруг нуля: `step` клеток между точками. */
export function glyphs(text: string, step: number): [number, number][] {
  const out: [number, number][] = []
  const w = text.length * 5 - 1
  ;[...text].forEach((ch, n) => DIGITS[ch]?.forEach((row, y) => [...row].forEach((c, x) => c === '#' && out.push([(n * 5 + x - (w - 1) / 2) * step, (y - 3) * step]))))
  return out
}

/** Один разрыв: из точки во все стороны. `size` — радиус в клетках. */
export function burst(kind: Kind, x: number, y: number, size: number, c: Shades, rnd: Rnd): Spark[] {
  if (kind === 'year')
    return glyphs('2027', Math.max(2, Math.round(size / 3.5))).map(([dx, dy]) => ({ x, y, vx: 0, vy: 0, age: 0, life: 3.6 + rnd() * 0.5, fall: 0, drag: 0, c, tx: x + dx, ty: y + dy }))
  const n = kind === 'ring' ? 56 : kind === 'star' ? 80 : kind === 'willow' ? 80 : 130
  const drag = kind === 'willow' ? 1.3 : 2.1
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (kind === 'ring' ? 0 : rnd() * 0.2)
    // Шар: точки ближе к краю чаще. Кольцо и звезда держат форму.
    const r = kind === 'ring' ? (i % 7 === 0 ? 0.4 : 1) : kind === 'star' ? 0.45 + 0.55 * Math.abs(Math.cos(a * 2.5)) : Math.sqrt(rnd()) * 0.75 + 0.25
    const v = size * drag * r
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: (kind === 'willow' ? 2.4 : 1.5) + rnd() * 0.6, fall: kind === 'willow' ? 15 : 9, drag, c }
  })
}

/** Шаг точки. false — погасла. */
export function move(s: Spark, dt: number): boolean {
  s.age += dt
  if (s.age >= s.life) return false
  if (s.tx !== undefined) {
    const k = Math.min(1, dt * 7)
    s.x += (s.tx - s.x) * k
    s.y += (s.ty! - s.y) * k
    if (s.life - s.age < 0.7) s.ty! += dt * 9
    return true
  }
  const slow = Math.exp(-s.drag * dt)
  s.vx *= slow
  s.vy = s.vy * slow + s.fall * dt
  s.x += s.vx * dt
  s.y += s.vy * dt
  return true
}
/** Ступень яркости 0…2 по прожитой доле. */
export const shade = (s: Pick<Spark, 'age' | 'life'>): 0 | 1 | 2 => (s.age < s.life * 0.3 ? 0 : s.age < s.life * 0.75 ? 1 : 2)

interface Rocket { x: number; y: number; vy: number; top: number; kind: Kind; c: Shades; size: number }
interface Flake { x: number; y: number; v: number; p: number }

const SKY = ['#0a0d2b', '#0e1236', '#131842', '#1a2050', '#232a60', '#2e3570']
const SNOW = '#b4c2ec'
const SNOW_DIM = '#6b7cc0'
const PINE_SNOW = '#4f6fa8'
const LAMPS = ['#ff5b5b', '#ffd34d', '#5be37d', '#5bb8ff']
/** Клетка в точках экрана: столько же, сколько у пикселей интерфейса. */
const CELL = 4
const LAUNCH_S = 0.4
/** Цифры года возвращаются: окно открыли не в первую секунду. */
const YEAR_S = 9

export class NightScene {
  private w = 0
  private h = 0
  private ground = 0
  private back = document.createElement('canvas')
  private sparks: Spark[] = []
  private rockets: Rocket[] = []
  private flakes: Flake[] = []
  private lamps: [number, number, number][] = []
  private glow: { c: string; k: number } = { c: '#ffffff', k: 0 }
  private next = 0
  private t = 0
  private year = 0.9
  private flash: [number, number, number][] = []
  private g: CanvasRenderingContext2D | null

  constructor(private canvas: HTMLCanvasElement, private rnd: Rnd = Math.random) {
    this.g = canvas.getContext('2d')
  }

  resize(width: number, height: number) {
    const [w, h] = [Math.max(80, Math.ceil(width / CELL)), Math.max(60, Math.ceil(height / CELL))]
    if (w === this.w && h === this.h) return
    this.w = this.canvas.width = this.back.width = w
    this.h = this.canvas.height = this.back.height = h
    this.ground = Math.round(h * 0.78)
    this.flakes = Array.from({ length: Math.round((w * h) / 1100) }, () => ({ x: this.rnd() * w, y: this.rnd() * h, v: 5 + this.rnd() * 9, p: this.rnd() * 6.3 }))
    this.paint()
  }

  /** Кадр без движения: салют застыл раскрытым. */
  still() {
    const at: [number, number, Kind][] = [[0.14, 0.24, 'ball'], [0.86, 0.2, 'willow'], [0.28, 0.44, 'ring'], [0.74, 0.42, 'star']]
    this.sparks = at.flatMap(([x, y, kind], i) => burst(kind, x * this.w, y * this.h, this.h * 0.14, COLORS[i]!, this.rnd))
    for (let i = 0; i < 9; i++) this.sparks.forEach((s) => move(s, 0.05))
    this.draw()
  }

  frame(dt: number) {
    this.t += dt
    this.next -= dt
    if (this.next <= 0) this.launch()
    this.rockets = this.rockets.filter((r) => {
      r.y += r.vy * dt
      if (r.y > r.top) return true
      this.sparks.push(...burst(r.kind, r.x, r.y, r.size, r.c, this.rnd))
      this.glow = { c: r.c[1], k: 1 }
      this.flash.push([r.x, r.y, 0.09])
      return false
    })
    this.sparks = this.sparks.filter((s) => move(s, dt))
    this.glow.k = Math.max(0, this.glow.k - dt * 1.5)
    this.flash = this.flash.flatMap(([x, y, s]): [number, number, number][] => (s > dt ? [[x, y, s - dt]] : []))
    for (const f of this.flakes) {
      f.y += f.v * dt
      f.x += Math.sin(this.t + f.p) * 3 * dt
      if (f.y > this.h) (f.y = -1), (f.x = this.rnd() * this.w)
    }
    this.draw()
  }

  private launch() {
    const r = this.rnd
    const fire = (x: number, top: number, kind: Kind, size: number, c: Shades) => this.rockets.push({ x: x * this.w, y: this.ground, vy: -this.h * (0.62 + r() * 0.2), top: top * this.h, kind, c, size: size * this.h })
    const color = () => COLORS[Math.floor(r() * COLORS.length)]!
    // Первый залп — сразу и по всей ширине, следом цифры года под заголовком.
    if (this.t > this.year) {
      this.year = this.t + YEAR_S
      fire(0.5, 0.41, 'year', 0.075, COLORS[0]!)
    }
    const volley = this.t < 0.2 || r() < 0.16
    // По бокам: середина — заголовку и сундуку.
    const side = () => (r() < 0.5 ? 0.05 + r() * 0.25 : 0.7 + r() * 0.25)
    for (let i = 0; i < (volley ? 5 : 1); i++) fire(side(), 0.1 + r() * 0.34, KINDS[Math.floor(r() * KINDS.length)]!, 0.13 + r() * 0.09, color())
    this.next = LAUNCH_S * (0.7 + r() * 0.8) * (volley ? 2 : 1)
  }

  private draw() {
    const { g, w, h } = this
    if (!g) return
    g.drawImage(this.back, 0, 0)
    // Вспышка ложится на снег и крыши тремя ступенями.
    const k = Math.ceil(this.glow.k * 3) / 3
    if (k > 0) {
      g.globalAlpha = k * 0.2
      g.fillStyle = this.glow.c
      g.fillRect(0, this.ground - Math.round(h * 0.02), w, h)
      g.globalAlpha = 1
    }
    const on = Math.floor(this.t * 1.6)
    this.lamps.forEach(([x, y, c], i) => {
      g.fillStyle = (i + on) % 3 ? LAMPS[c]! : '#4a4668'
      g.fillRect(x, y, 1, 1)
    })
    for (const r of this.rockets) {
      g.fillStyle = r.c[0]
      g.fillRect(Math.round(r.x), Math.round(r.y), 1, 2)
      g.fillStyle = r.c[2]
      g.fillRect(Math.round(r.x), Math.round(r.y) + 2, 1, 4)
    }
    for (const s of this.sparks) {
      const n = shade(s)
      const [x, y] = [Math.round(s.x), Math.round(s.y)]
      // Хвост за точкой: две ступени темнее.
      if (n < 2 && s.tx === undefined)
        for (const [back, c] of [[3, 2], [1.6, n + 1]] as const) {
          const v = Math.max(8, Math.hypot(s.vx, s.vy))
          g.fillStyle = s.c[Math.min(2, c)]!
          g.fillRect(Math.round(s.x - (s.vx / v) * back), Math.round(s.y - (s.vy / v) * back), 1, 1)
        }
      g.fillStyle = s.c[n]
      const big = s.tx !== undefined ? 3 : s.age < s.life * 0.55 ? 2 : 1
      g.fillRect(x, y, big, big)
    }
    g.fillStyle = '#ffffff'
    for (const [x, y] of this.flash) {
      g.fillRect(Math.round(x) - 3, Math.round(y) - 1, 7, 3)
      g.fillRect(Math.round(x) - 1, Math.round(y) - 3, 3, 7)
    }
    g.fillStyle = '#e8efff'
    for (const f of this.flakes) g.fillRect(Math.round(f.x), Math.round(f.y), 1, 1)
  }

  /** Небо, лес и деревня рисуются один раз на размер окна. */
  private paint() {
    const g = this.back.getContext('2d')
    if (!g) return
    const { w, h, ground, rnd } = this
    const band = ground / SKY.length
    SKY.forEach((c, i) => {
      g.fillStyle = c
      g.fillRect(0, Math.floor(i * band), w, Math.ceil(band) + 1)
      // Шов между полосами — шахматкой в две строки.
      if (i) for (let x = 0; x < w; x += 2) g.fillRect(x, Math.floor(i * band) - 1, 1, 1), g.fillRect(x + 1, Math.floor(i * band) - 3, 1, 1)
    })
    for (let i = 0; i < (w * ground) / 420; i++) {
      g.fillStyle = rnd() < 0.25 ? '#ffffff' : '#7f8cc9'
      g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * ground * 0.8), 1, 1)
    }
    const line = (x: number, base: number, a: number, f: number, p: number) => Math.round(base + Math.sin(x * f + p) * a + Math.sin(x * f * 2.7 + p) * a * 0.4)
    const hill = (base: number, a: number, f: number, p: number, body: string, snow: string) => {
      for (let x = 0; x < w; x++) {
        const y = line(x, base, a, f, p)
        g.fillStyle = body
        g.fillRect(x, y, 1, h - y)
        g.fillStyle = snow
        g.fillRect(x, y, 1, 2)
      }
    }
    hill(ground - h * 0.1, h * 0.03, 0.021, 1.3, '#1c2352', '#38437f')
    const pine = (x: number, y: number, s: number) => {
      g.fillStyle = '#2b2140'
      g.fillRect(x, y - 2, 1, 3)
      for (let r = 0; r < s; r++) {
        const half = Math.floor((r % 5) * 0.8 + r * 0.24)
        g.fillStyle = r % 5 === 0 ? PINE_SNOW : r % 2 ? '#17493f' : '#1d5a48'
        g.fillRect(x - half, y - s + r - 2, half * 2 + 1, 1)
      }
    }
    for (let x = 4; x < w; x += 7 + Math.floor(rnd() * 9)) pine(x, line(x, ground - h * 0.03, h * 0.012, 0.03, 0.4), Math.round(h * (0.09 + rnd() * 0.07)))
    this.lamps = []
    const house = (x: number, s: number, wall: string, dark: string) => {
      const y = ground + 2
      const [hw, hh] = [Math.round(s), Math.round(s * 0.62)]
      g.fillStyle = wall
      g.fillRect(x, y - hh, hw, hh)
      g.fillStyle = dark
      for (let r = 2; r < hh; r += 3) g.fillRect(x, y - hh + r, hw, 1)
      // Крыша ступенями, сверху снег.
      const steps = Math.ceil(hw / 4)
      for (let r = 0; r < steps; r++) {
        g.fillStyle = '#4a2f3a'
        g.fillRect(x - 2 + r * 2, y - hh - r - 1, hw + 4 - r * 4, 1)
        g.fillStyle = SNOW
        g.fillRect(x - 2 + r * 2, y - hh - r - 2, 2, 1)
        g.fillRect(x + hw - r * 2, y - hh - r - 2, 2, 1)
      }
      g.fillStyle = SNOW
      g.fillRect(x - 2 + steps * 2, y - hh - steps - 1, Math.max(1, hw + 4 - steps * 4), 1)
      g.fillStyle = '#5c3a2a'
      const door = x + Math.floor(hw / 2) - 1
      g.fillRect(door, y - Math.round(hh * 0.55), 3, Math.round(hh * 0.55))
      for (const wx of [x + 3, x + hw - 7]) {
        g.fillStyle = '#ffcf5c'
        g.fillRect(wx, y - Math.round(hh * 0.68), 4, 4)
        g.fillStyle = '#8a5a2a'
        g.fillRect(wx + 2, y - Math.round(hh * 0.68), 1, 4)
      }
      for (let i = 0; i <= hw; i += 3) this.lamps.push([x + i, y - hh + 1 + ((i / 3) % 2), Math.floor(rnd() * 4)])
    }
    const s = h * 0.17
    house(Math.round(w * 0.05), s * 1.1, '#6b4a3a', '#573a2e')
    house(Math.round(w * 0.2), s * 0.8, '#7a5540', '#634330')
    house(Math.round(w * 0.73), s * 0.85, '#7a5540', '#634330')
    house(Math.round(w * 0.86), s * 1.15, '#6b4a3a', '#573a2e')
    for (let x = 0; x < w; x++) {
      const y = line(x, ground + 1, h * 0.008, 0.045, 2)
      g.fillStyle = SNOW_DIM
      g.fillRect(x, y, 1, h - y)
      g.fillStyle = SNOW
      g.fillRect(x, y, 1, 3)
    }
    for (let i = 0; i < (w * (h - ground)) / 90; i++) {
      g.fillStyle = rnd() < 0.5 ? SNOW : '#5a6ab0'
      g.fillRect(Math.floor(rnd() * w), ground + 7 + Math.floor(rnd() * (h - ground)), 1 + Math.floor(rnd() * 3), 1)
    }
  }
}
