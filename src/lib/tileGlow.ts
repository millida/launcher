// Плитки серверов в цветах сервера (владелец 15.12.2026, 21:59): на наведении и фокусе подложка подписи — живая волна
// цветов логотипа, как фон PS, а не серая. Hypixel — жёлто-оранжевый, FunTime — свой и т. д.
// Цвета считаются один раз на логотип (кэш в памяти), тем же правилом, что tools/server-accents.py для меню визуалов мода:
// 24 сектора тона, серое/чёрное/белое не считаются, вес = насыщенность × яркость, до трёх разных тонов.
// Проявление 120 мс ease-out (CSS), цикл кадров только у плиток под курсором/в фокусе; reduced-motion и лёгкий режим — статичный кадр.
// Модуль грузится лениво с экрана «Серверы» и в стартовый бюджет не входит.

import { shrink } from './shrink'
import '../styles/19-tile-glow.css'

type Acc = { a: number[][]; tone: string; btn: string; ink: string }

const W = 96
const H = 56
const TAU = Math.PI * 2
const cache = new Map<string, Promise<Acc | null>>()
const live = new Set<HTMLCanvasElement>()
let raf = 0
const T0 = performance.now()

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('m-lite')

function hsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const mx = Math.max(r, g, b)
  const d = mx - Math.min(r, g, b)
  let h = 0
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [((h / 6) + 1) % 1, mx ? d / mx : 0, mx]
}
function rgbOf(h: number, s: number, v: number): number[] {
  const f = (n: number) => {
    const k = (n + h * 6) % 6
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
  }
  return [f(5), f(3), f(1)]
}
const lum = (c: number[]) => {
  const f = (x: number) => ((x /= 255) <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
}

function accents(img: CanvasImageSource): Acc | null {
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return null
    g.drawImage(img, 0, 0, 32, 32)
    const d = g.getImageData(0, 0, 32, 32).data
    const bins = new Map<number, number[]>()
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 160) continue
      const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2])
      if (v < 0.22 || s < 0.28) continue
      const k = Math.floor(h * 24) % 24
      const e = bins.get(k) || [0, 0, 0, 0, 0]
      e[0] += d[i]
      e[1] += d[i + 1]
      e[2] += d[i + 2]
      e[3]++
      e[4] += s * v
      bins.set(k, e)
    }
    const top = [...bins.values()].sort((x, y) => y[4] - x[4])
    const out: number[][] = []
    for (const e of top) {
      const col = [e[0] / e[3], e[1] / e[3], e[2] / e[3]]
      const h = hsv(col[0], col[1], col[2])[0]
      if (out.some((o) => { const oh = hsv(o[0], o[1], o[2])[0]; return Math.min(Math.abs(h - oh), 1 - Math.abs(h - oh)) < 0.06 })) continue
      if (out.length && e[4] < 0.06 * top[0][4]) break
      out.push(col)
      if (out.length === 3) break
    }
    if (!out.length) return null
    const [h, s, v] = hsv(out[0][0], out[0][1], out[0][2])
    while (out.length < 3) out.push(rgbOf((h + (out.length === 1 ? 0.04 : 0.96)) % 1, s * 0.85, Math.min(1, v * (out.length === 1 ? 1.15 : 0.7))))
    // тёмный жёлтый читается болотным — тон уводим в янтарь (как tools/server-accents.py)
    const t = rgbOf(h > 0.12 && h < 0.2 ? 0.09 : h, Math.min(1, s * 0.95), 0.22)
    // кнопка — самый живой из цветов, не темнее V 0,72: тёмный логотип (RPM) не даёт кнопку-невидимку
    const vivid = out.map((x) => hsv(x[0], x[1], x[2])).sort((p, q) => q[1] * q[2] - p[1] * p[2])[0]
    const b = rgbOf(vivid[0], Math.min(0.9, vivid[1]), Math.max(0.72, vivid[2]))
    return { a: out.map((x) => x.map(Math.round)), tone: `rgb(${t.join(',')})`, btn: `rgb(${b.join(',')})`, ink: 1.05 / (lum(b) + 0.05) >= (lum(b) + 0.05) / 0.0556 ? '#ffffff' : '#101114' } // текст — где контраст выше
  } catch {
    return null
  }
}

function load(src: string): Promise<Acc | null> {
  let p = cache.get(src)
  if (!p) {
    p = shrink(src, 32, 32).then(accents, () => null)
    cache.set(src, p)
  }
  return p
}

function ribbon(c: CanvasRenderingContext2D, t: number, y0: number, amp: number, len: number, speed: number, thick: number, col: string) {
  c.beginPath()
  for (let x = 0; x <= W; x += 3) {
    const y = y0 + Math.sin(x / len + t * speed) * amp + Math.sin(x / (len * 0.47) - t * speed * 0.6) * amp * 0.35
    if (x === 0) c.moveTo(x, y)
    else c.lineTo(x, y)
  }
  for (let x = W; x >= 0; x -= 3) c.lineTo(x, y0 + thick + Math.sin(x / len + t * speed + 0.9) * amp * 0.8 + Math.sin(x / (len * 0.53) - t * speed * 0.5) * amp * 0.3)
  c.closePath()
  c.fillStyle = col
  c.fill()
}

const accOf = new WeakMap<HTMLCanvasElement, Acc>()
function draw(cv: HTMLCanvasElement, t: number) {
  const s = accOf.get(cv)
  if (s) paint(cv, s, t)
}
function paint(cv: HTMLCanvasElement, s: Acc, t: number) {
  const c = cv.getContext('2d')
  if (!c) return
  c.fillStyle = s.tone
  c.fillRect(0, 0, W, H)
  ribbon(c, t, H * 0.42, 7, 17, TAU / 9, 14, `rgba(${s.a[0]},.58)`)
  ribbon(c, t, H * 0.56, 6, 23, TAU / 7, 10, `rgba(${s.a[1]},.46)`)
  ribbon(c, t, H * 0.3, 4, 13, TAU / 11, 7, `rgba(${s.a[2]},.36)`)
}
function loop(ts: number) {
  live.forEach((cv) => draw(cv, (ts - T0) / 1000))
  raf = live.size ? requestAnimationFrame(loop) : 0
}

async function on(tile: HTMLElement) {
  const src = tile.dataset.glow
  const body = tile.querySelector<HTMLElement>('.ph-card-body')
  if (!src || !body) return
  tile.classList.add('glow-on')
  const s = await load(src)
  if (!s || !tile.classList.contains('glow-on')) return
  let cv = body.querySelector<HTMLCanvasElement>('canvas.v8-glow-wave')
  if (!cv) {
    cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    cv.className = 'v8-glow-wave'
    cv.setAttribute('aria-hidden', 'true')
    body.prepend(cv)
    tile.style.setProperty('--glow-a1', s.btn)
    tile.style.setProperty('--glow-ink', s.ink)
  }
  accOf.set(cv, s)
  draw(cv, (performance.now() - T0) / 1000)
  tile.classList.add('glow-ready')
  if (still()) return
  live.add(cv)
  if (!raf) raf = requestAnimationFrame(loop)
}
function off(tile: HTMLElement) {
  // data-ps психфокуса обновляется позже события ухода — по нему не судим, иначе подсветка залипает на прошлой плитке
  if (tile.matches(':hover, :focus-visible')) return
  tile.classList.remove('glow-on')
  const cv = tile.querySelector<HTMLCanvasElement>('canvas.v8-glow-wave')
  if (cv) live.delete(cv)
}

function bind(root: Document | HTMLElement): () => void {
  const pick = (e: Event) => (e.target instanceof Element ? (e.target.closest('.v8-glow[data-glow]') as HTMLElement | null) : null)
  const enter = (e: Event) => {
    const t = pick(e)
    if (t && !t.classList.contains('glow-on')) void on(t)
  }
  const leave = (e: Event) => {
    const t = pick(e)
    const to = (e as MouseEvent | FocusEvent).relatedTarget
    if (t && !(to instanceof Node && t.contains(to))) requestAnimationFrame(() => off(t))
  }
  root.addEventListener('pointerover', enter)
  root.addEventListener('focusin', enter)
  root.addEventListener('pointerout', leave)
  root.addEventListener('focusout', leave)
  return () => {
    root.removeEventListener('pointerover', enter)
    root.removeEventListener('focusin', enter)
    root.removeEventListener('pointerout', leave)
    root.removeEventListener('focusout', leave)
    live.clear()
    cancelAnimationFrame(raf)
    raf = 0
  }
}

let users = 0
let unbind: (() => void) | null = null
/** Подключить подсветку цветами сервера ко всем `.v8-glow[data-glow]` (делегирование на document, одно на всех). Возвращает отписку. */
export function attachTileGlow(): () => void {
  users++
  if (!unbind) unbind = bind(document)
  let done = false
  return () => {
    if (done) return
    done = true
    if (--users === 0 && unbind) {
      unbind()
      unbind = null
    }
  }
}

/** Цвет подложки по картинке (тот же разбор тонов, что у подсветки плиток серверов); null — картинки нет или она закрыта CORS. */
export async function tintOf(src: string): Promise<{ tone: string; btn: string; ink: string } | null> {
  const a = await load(src)
  return a ? { tone: a.tone, btn: a.btn, ink: a.ink } : null
}

/** Три цвета волны из hex-подложки сервера (логотип не читается): тон и два соседних оттенка. */
function accOfTint(hex: string): Acc {
  const n = parseInt(hex.slice(1), 16)
  const [h, s, v] = hsv((n >> 16) & 255, (n >> 8) & 255, n & 255)
  const a = [0, 0.07, 0.93].map((d, i) => rgbOf((h + d) % 1, Math.min(1, s * 1.1 + 0.1), Math.min(1, v * (i === 0 ? 1.5 : 1.3) + 0.12)))
  return { a, tone: `rgb(${rgbOf(h, Math.min(1, s * 0.95), 0.22).join(',')})`, btn: `rgb(${a[0]})`, ink: '#101114' }
}

const bound = new WeakMap<HTMLCanvasElement, () => void>()
/**
 * Фон карточки сервера без баннера: статичный кадр волны в цветах логотипа (нет цветов — в оттенках подложки).
 * Кадры идут только пока карточка под курсором или в фокусе; reduced-motion и лёгкий режим — всегда статика.
 * Возвращает отписку.
 */
export function bindCardWave(cv: HTMLCanvasElement, card: HTMLElement, logo: string | undefined, tint: string): () => void {
  let dead = false
  let rid = 0
  let acc: Acc = accOfTint(tint)
  const frame = (ts: number) => {
    paint(cv, acc, (ts - T0) / 1000)
    rid = card.matches(':hover, :focus-within, [data-ps="focus"]') && !still() ? requestAnimationFrame(frame) : 0
  }
  const kick = () => {
    if (!rid && !dead && !still()) rid = requestAnimationFrame(frame)
  }
  bound.get(cv)?.()
  paint(cv, acc, 6)
  if (logo) {
    void load(logo).then((a) => {
      if (dead || !a) return
      acc = a
      paint(cv, acc, 6)
    })
  }
  card.addEventListener('pointerenter', kick)
  card.addEventListener('focusin', kick)
  const off = () => {
    dead = true
    cancelAnimationFrame(rid)
    card.removeEventListener('pointerenter', kick)
    card.removeEventListener('focusin', kick)
  }
  bound.set(cv, off)
  return off
}
