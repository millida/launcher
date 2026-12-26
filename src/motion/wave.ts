import { backdropLive, onRenderGate } from '../lib/renderGate'
import { onStrain, strained } from '../lib/strain'
import { useViewPrefs } from '../state/viewPrefs'
import { motionLevel, onLevel } from './level'
import { requestBeat } from '../lib/beat'

/**
 * Фон-волна. Холст 96×54 без размытия: мягкость даёт само растяжение маленькой картинки на окно, поэтому на видеокарте
 * это один обычный слой. Три ленты света: сверху край чёткий, вниз свет тает, как занавес.
 * 30 кадров в секунду; окно ушло с экрана, идёт игра или мышь молчит 20 с — волна плавно встаёт и не тратит ничего.
 */
const W = 96
const H = 54
const COLOR_MS = 600
const SLEEP_MS = 20_000

type Rgb = [number, number, number]
type Tone = { base: Rgb; low: Rgb; a: Rgb; b: Rgb; c: Rgb; k: number }

export const LOBBY_WAVE = ['hsl(234 62% 46%)', 'hsl(178 58% 46%)', 'hsl(272 56% 58%)']

/** Экран со своим цветом волны (магазин: у каждой вкладки свой оттенок) — обложки его не перекрашивают. */
export const waveOwner: { id: string; colors: string[] | null } = { id: '', colors: null }

function rgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

const parse = (c: string | undefined): [number, number, number] => {
  const m = /hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/.exec(c ?? '')
  return m ? [+m[1]!, +m[2]! / 100, +m[3]! / 100] : [150, 0.4, 0.4]
}

/** Цвета обложки → глубокий тон фона и три светлые ленты. */
function toneOf(colors: string[], strong: boolean): Tone {
  const [a, b, c] = [parse(colors[0]), parse(colors[1] ?? colors[0]), parse(colors[2] ?? colors[0])]
  const boost = strong ? 1.45 : 1
  const s = (x: number, cap: number) => Math.min(strong ? 0.75 : cap, x * 0.62 * boost)
  const l = strong ? 0.2 : 0.16
  return {
    base: rgb(a[0], s(a[1], 0.55), l + 0.05),
    low: rgb(a[0], s(a[1], 0.55), l - 0.06),
    a: rgb(b[0], s(b[1], 0.5), 0.52),
    b: rgb(c[0], s(c[1], 0.5), 0.58),
    c: rgb(b[0], s(b[1], 0.5), 0.68),
    k: strong ? 2.3 : 1.15,
  }
}

const mix = (x: Rgb, y: Rgb, k: number): Rgb => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]
const blend = (x: Tone, y: Tone, k: number): Tone => ({ base: mix(x.base, y.base, k), low: mix(x.low, y.low, k), a: mix(x.a, y.a, k), b: mix(x.b, y.b, k), c: mix(x.c, y.c, k), k: x.k + (y.k - x.k) * k })

let canvas: HTMLCanvasElement | null = null
let ctx: CanvasRenderingContext2D | null = null
let img: ImageData | null = null
let from = toneOf(LOBBY_WAVE, true)
let to = from
let changedAt = -COLOR_MS
let phase = 9
let speed = 0
let raf = 0
let lastTick = 0
let touchedAt = 0

// Ступени 8-битного цвета на плавной заливке видны полосами: шум в полступени их прячет.
const DITHER = Float32Array.from({ length: W * H }, (_, i) => (((i * 7919 + ((i / W) | 0) * 104729) % 97) / 97) - 0.5)

/** Лента: середина, полутолщина вверх (чётко) и вниз (тает). */
const RIBBONS = [
  { y: 0.5, amp: 0.085, len: 17, v: (2 * Math.PI) / 32, up: 1.7, down: 7.5, a: 0.34, key: 'a' as const },
  { y: 0.6, amp: 0.07, len: 23, v: (2 * Math.PI) / 24, up: 1.4, down: 5.5, a: 0.28, key: 'b' as const },
  { y: 0.41, amp: 0.05, len: 14, v: (2 * Math.PI) / 38, up: 1.1, down: 4, a: 0.17, key: 'c' as const },
]

/** Высота и яркость лент в одном столбце. Холст рисуется 30 раз в секунду всё время, пока открыто лобби: новых массивов на столбец не заводим, их уборка стоила дороже самой волны. */
const line = new Float64Array(RIBBONS.length)
const glow = new Float64Array(RIBBONS.length)

const nowTone = () => blend(from, to, Math.min(1, (performance.now() - changedAt) / COLOR_MS))

function draw() {
  if (!ctx || !img) return
  const tone = nowTone()
  const d = img.data
  for (let x = 0; x < W; x++) {
    for (let i = 0; i < 3; i++) {
      const r = RIBBONS[i]!
      line[i] = (r.y + Math.sin(x / r.len + phase * r.v) * r.amp + Math.sin(x / (r.len * 0.47) - phase * r.v * 0.6) * r.amp * 0.35) * H
      // Вдоль ленты свет неровный: где-то гуще, где-то почти нет.
      glow[i] = r.a * tone.k * (0.62 + 0.38 * Math.sin(x / (r.len * 1.7) + phase * r.v * 0.8 + i * 2))
    }
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1)
      let r = tone.base[0] + (tone.low[0] - tone.base[0]) * v
      let g = tone.base[1] + (tone.low[1] - tone.base[1]) * v
      let b = tone.base[2] + (tone.low[2] - tone.base[2]) * v
      for (let i = 0; i < 3; i++) {
        const rib = RIBBONS[i]!
        const q = (y - line[i]!) / (y < line[i]! ? rib.up : rib.down)
        if (q > 3 || q < -3) continue
        const k = Math.min(0.85, glow[i]! * Math.exp(-q * q))
        const c = tone[rib.key]
        r += (c[0] - r) * k
        g += (c[1] - g) * k
        b += (c[2] - b) * k
      }
      const p = (y * W + x) * 4
      const n = DITHER[y * W + x]!
      d[p] = r + n
      d[p + 1] = g + n
      d[p + 2] = b + n
      d[p + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

const still = () => motionLevel() !== 'full' || !useViewPrefs.getState().bgAnim
/** Поверх стоит сцена: волну не видно, считать её незачем. */
let covered = false
export function coverWave(on: boolean) {
  if (on === covered) return
  covered = on
  if (!on) wake()
}
const awake = () => !covered && !still() && !strained() && backdropLive() && performance.now() - touchedAt < SLEEP_MS

function tick(ts: number) {
  raf = 0
  const dt = Math.min(0.1, (ts - lastTick) / 1000)
  lastTick = ts
  // Разгон и остановка — за секунду: волна не дёргается, когда засыпает и просыпается.
  speed += ((awake() ? 1 : 0) - speed) * Math.min(1, dt * 3)
  phase += dt * speed
  if (covered) return void (speed = 0)
  draw()
  if (speed > 0.02 || awake() || performance.now() - changedAt < COLOR_MS) next()
  else speed = 0
}

/** В общем такте с героем и снегом (lib/beat): 30 раз в секунду на любом мониторе, а пока едет лента — ни одного. */
function next() {
  if (raf) return
  raf = requestBeat(tick)
}

function wake() {
  touchedAt = performance.now()
  if (raf || !canvas || covered || !backdropLive()) return
  if (still() && touchedAt - changedAt > COLOR_MS) return
  lastTick = performance.now()
  next()
}

export function mountWave(host: HTMLElement) {
  if (canvas?.isConnected) return
  canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  canvas.className = 'mo-wave'
  canvas.setAttribute('aria-hidden', 'true')
  host.appendChild(canvas)
  ctx = canvas.getContext('2d', { alpha: false })
  img = ctx?.createImageData(W, H) ?? null
  draw()
  wake()
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus']) window.addEventListener(e, wake, { passive: true, capture: true })
  onRenderGate(wake)
  onStrain(wake)
  onLevel(wake)
  useViewPrefs.subscribe(wake)
}

export function setWave(colors: string[], strong = false) {
  const next = toneOf(colors, strong)
  from = nowTone()
  to = next
  changedAt = performance.now()
  wake()
}

/** Тот же кадр волны для слоя, который закрывает фон целиком (поиск). */
export const waveCanvas = () => canvas
