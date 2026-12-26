import type { RGB } from './fxCore'
import { cssOf } from './fxCore'

/**
 * Фигура игрока для превью эффектов: вид спереди 16×32 пикселя, один пиксель скина —
 * один пиксель холста. Свой скин игрока (аура, след, серия) или Стив (жертва эффекта
 * убийства) — не серый манекен. Стив нарисован здесь же: превью не ждёт сети.
 */

export interface Figure {
  img: HTMLCanvasElement
  slim: boolean
  /** Окно примерки: игрока рисует 3D-сцена под холстом, холст рисует только эффект. */
  blank?: boolean
}

export type PartName = 'head' | 'body' | 'armR' | 'armL' | 'legR' | 'legL'
type Rect = readonly [number, number, number, number]

/** Где часть лежит на холсте фигуры 16×32 (armR — правая рука игрока, слева у зрителя). */
export function partRect(name: PartName, slim: boolean): Rect {
  switch (name) {
    case 'head':
      return [4, 0, 8, 8]
    case 'body':
      return [4, 8, 8, 12]
    case 'armR':
      return slim ? [1, 8, 3, 12] : [0, 8, 4, 12]
    case 'armL':
      return [12, 8, slim ? 3 : 4, 12]
    case 'legR':
      return [4, 20, 4, 12]
    case 'legL':
      return [8, 20, 4, 12]
  }
}

export const PARTS: readonly PartName[] = ['legR', 'legL', 'body', 'armR', 'armL', 'head']

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/* ---------- Стив ---------- */

const STEVE_PAL: Record<string, string> = {
  h: '#3b2615',
  s: '#c6957a',
  S: '#a87458',
  n: '#8f5a45',
  w: '#ffffff',
  e: '#4a3b8c',
  m: '#6a3c28',
  c: '#00afaf',
  C: '#008a8a',
  p: '#3b3ba0',
  P: '#2e2e80',
  g: '#5f5f5f',
}

const STEVE = [
  '....hhhhhhhh....',
  '....hhhhhhhh....',
  '....hssssssh....',
  '....ssssssss....',
  '....swessews....',
  '....sssnnsss....',
  '....ssmssmss....',
  '....ssmmmmss....',
  'cccccccssccccccc',
  'cccccccccccccccc',
  'Cccccccccccccccc',
  'CcccccccccccCccc',
  'SsssccccccccssSs',
  'SssscccccccCsssS',
  'SssscccccccCsssS',
  'SssscccccccCsssS',
  'SssscccccccCsssS',
  'SssscccccccCsssS',
  'SssscccccccCsssS',
  'SSSScccccccCSSSS',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....pppPPppp....',
  '....gggggggg....',
  '....gggggggg....',
]

let steve: Figure | null = null

/** Стив по умолчанию: рисуется один раз, без сети. */
export function defaultFigure(): Figure {
  if (steve) return steve
  const img = canvas(16, 32)
  const g = img.getContext('2d')!
  STEVE.forEach((row, y) => {
    for (let x = 0; x < 16; x++) {
      const c = STEVE_PAL[row[x]]
      if (!c) continue
      g.fillStyle = c
      g.fillRect(x, y, 1, 1)
    }
  })
  steve = { img, slim: false }
  return steve
}

/* ---------- скин игрока ---------- */

const loaded = new Map<string, Promise<Figure>>()

/** Передние грани скина в фигуру 16×32: голова, тело, руки, ноги и их вторые слои. */
export function loadFigure(url: string, slim: boolean): Promise<Figure> {
  const key = url + (slim ? '#slim' : '')
  const known = loaded.get(key)
  if (known) return known
  const job = new Promise<Figure>((resolve, reject) => {
    const im = new Image()
    im.decoding = 'async'
    im.onload = () => {
      try {
        resolve(figureFromSkin(im, slim))
      } catch (e) {
        reject(e)
      }
    }
    im.onerror = () => reject(new Error('skin'))
    im.src = url
  })
  job.catch(() => loaded.delete(key))
  loaded.set(key, job)
  return job
}

function figureFromSkin(im: HTMLImageElement, slim: boolean): Figure {
  const s = im.naturalWidth / 64
  const legacy = im.naturalHeight * 2 === im.naturalWidth
  const img = canvas(16, 32)
  const g = img.getContext('2d')!
  g.imageSmoothingEnabled = false
  const aw = slim ? 3 : 4
  const put = (sx: number, sy: number, w: number, h: number, dx: number, dy: number, mirror = false) => {
    if (mirror) {
      g.save()
      g.translate(dx + w, dy)
      g.scale(-1, 1)
      g.drawImage(im, sx * s, sy * s, w * s, h * s, 0, 0, w, h)
      g.restore()
    } else g.drawImage(im, sx * s, sy * s, w * s, h * s, dx, dy, w, h)
  }
  const armR = partRect('armR', slim)
  const armL = partRect('armL', slim)
  // первый слой
  put(8, 8, 8, 8, 4, 0)
  put(20, 20, 8, 12, 4, 8)
  put(44, 20, aw, 12, armR[0], 8)
  put(4, 20, 4, 12, 4, 20)
  if (legacy) {
    put(44, 20, aw, 12, armL[0], 8, true)
    put(4, 20, 4, 12, 8, 20, true)
  } else {
    put(36, 52, aw, 12, armL[0], 8)
    put(20, 52, 4, 12, 8, 20)
  }
  // второй слой: шапка, куртка, рукава, штанины
  put(40, 8, 8, 8, 4, 0)
  if (!legacy) {
    put(20, 36, 8, 12, 4, 8)
    put(44, 36, aw, 12, armR[0], 8)
    put(52, 52, aw, 12, armL[0], 8)
    put(4, 36, 4, 12, 4, 20)
    put(4, 52, 4, 12, 8, 20)
  }
  return { img, slim }
}

/* ---------- отрисовка ---------- */

export interface FigureDraw {
  /** Центр ног на холсте, px. */
  x: number
  y: number
  alpha?: number
  /** Подкраска (урон — красный, заморозка — лёд), доля 0..1. */
  tint?: RGB
  tintK?: number
  /** Падение набок вокруг ног, рад. */
  roll?: number
  /** Правая рука (слева у зрителя): угол от «висит вниз», рад; вращение у плеча. */
  armR?: number
  /** Стирание клеток 2×2 по координатам клетки (u 0..7, v 0..15): пыль Таноса. */
  erase?: (u: number, v: number) => boolean
}

let scratch: HTMLCanvasElement | null = null
let scratchG: CanvasRenderingContext2D | null = null

function scratchCtx(): CanvasRenderingContext2D {
  if (!scratch) {
    scratch = canvas(16, 32)
    scratchG = scratch.getContext('2d')!
    scratchG.imageSmoothingEnabled = false
  }
  return scratchG!
}

function drawPartsTo(g: CanvasRenderingContext2D, fig: Figure, ox: number, oy: number, armR?: number) {
  for (const name of PARTS) {
    const [x, y, w, h] = partRect(name, fig.slim)
    if (name === 'armR' && armR) {
      // плечо — верх руки, 2 px вниз
      const px = ox + x + w / 2
      const py = oy + y + 2
      g.save()
      g.translate(px, py)
      g.rotate(armR)
      g.drawImage(fig.img, x, y, w, h, -w / 2, -2, w, h)
      g.restore()
      continue
    }
    g.drawImage(fig.img, x, y, w, h, ox + x, oy + y, w, h)
  }
}

export function drawFigure(g: CanvasRenderingContext2D, fig: Figure, o: FigureDraw) {
  if (fig.blank) return
  const a = o.alpha ?? 1
  if (a <= 0.01) return
  g.imageSmoothingEnabled = false
  g.globalCompositeOperation = 'source-over'
  const left = Math.round(o.x) - 8
  const top = Math.round(o.y) - 32
  const plain = !o.tint && !o.roll && !o.erase
  g.globalAlpha = a
  if (plain) {
    drawPartsTo(g, fig, left, top, o.armR)
    g.globalAlpha = 1
    return
  }
  const s = scratchCtx()
  s.globalCompositeOperation = 'source-over'
  s.globalAlpha = 1
  s.clearRect(0, 0, 16, 32)
  drawPartsTo(s, fig, 0, 0)
  if (o.erase) {
    s.globalCompositeOperation = 'destination-out'
    for (let v = 0; v < 16; v++) for (let u = 0; u < 8; u++) if (o.erase(u, v)) s.fillRect(u * 2, v * 2, 2, 2)
  }
  if (o.tint && o.tintK) {
    s.globalCompositeOperation = 'source-atop'
    s.globalAlpha = o.tintK
    s.fillStyle = cssOf(o.tint)
    s.fillRect(0, 0, 16, 32)
  }
  s.globalCompositeOperation = 'source-over'
  s.globalAlpha = 1
  if (o.roll) {
    g.save()
    g.translate(Math.round(o.x), Math.round(o.y))
    g.rotate(o.roll)
    g.drawImage(scratch!, -8, -32)
    g.restore()
  } else g.drawImage(scratch!, left, top)
  g.globalAlpha = 1
}

/** Глитч: тело полосами со сдвигом и цветным расслоением (сцена glitch мода). */
export function drawGlitchFigure(g: CanvasRenderingContext2D, fig: Figure, x: number, y: number, t: number, alpha: number) {
  const left = Math.round(x) - 8
  const top = Math.round(y) - 32
  g.imageSmoothingEnabled = false
  const tick = Math.floor(t / 60)
  for (let row = 0; row < 32; ) {
    const h = 2 + ((row * 7 + tick * 3) % 4)
    const r = Math.sin(row * 12.9898 + tick * 78.233) * 43758.5453
    const jitter = r - Math.floor(r)
    const off = jitter > 0.62 ? Math.round((jitter - 0.81) * 10) : 0
    g.globalAlpha = alpha
    g.drawImage(fig.img, 0, row, 16, h, left + off, top + row, 16, h)
    if (off) {
      g.globalCompositeOperation = 'lighter'
      g.globalAlpha = alpha * 0.55
      g.fillStyle = '#ff2a4f'
      g.fillRect(left + off - 2, top + row, 3, h)
      g.fillStyle = '#2af4ff'
      g.fillRect(left + off + 15, top + row, 3, h)
      g.globalCompositeOperation = 'source-over'
    }
    row += h
  }
  g.globalAlpha = 1
}

/** Одна часть тела, повёрнутая вокруг своего центра: рэгдолл. */
export function drawPart(g: CanvasRenderingContext2D, fig: Figure, name: PartName, cx: number, cy: number, rot: number, alpha: number) {
  const [x, y, w, h] = partRect(name, fig.slim)
  g.save()
  g.globalAlpha = alpha
  g.translate(Math.round(cx), Math.round(cy))
  g.rotate(rot)
  g.drawImage(fig.img, x, y, w, h, -w / 2, -h / 2, w, h)
  g.restore()
}
