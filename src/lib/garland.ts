import { catenaryDrop, type GarlandLayout } from './festiveMath'
import { LAMP_COLORS, dimColor, halo, lampPower } from './lamps'

/**
 * Гирлянда шапки окна: еловая ветка под снегом, провисающая цепной линией между бантами,
 * под ней на коротких проводках — лампы. Рисуется левая нить, правая — её точное зеркало
 * относительно оси названия: гирлянда симметрична до клетки. Лампы дышат и по ним бежит
 * волна (lampPower — тот же ритм у огней ёлки на фоне), ореол рисуется отдельным холстом
 * со смешением «экран»: свет ложится на шапку, а не закрашивает её.
 */

/** Экранных пикселей в клетке гирлянды. */
export const GARLAND_CELL = 2
/** Высота холста гирлянды, клеток: шапка 44 px = 22 клетки, плюс место ореолу. */
export const GARLAND_ROWS = 30
/** Провис пролёта, клеток. */
const SAG = 6
/** Верх ветки у креплений. */
const TOP = 3
/** Шаг ламп, клеток. */
const LAMP_STEP = 13

const PINE = { core: '#1c4a2b', deep: '#123522', mid: '#2c6b3a', light: '#4f9c52', tip: '#6fbd63' }
const SNOWC = { hi: '#f4f8ff', body: '#d3def5', shade: '#9fb0d8' }
const BOW = { R: '#dc3540', r: '#8d1b27', H: '#ff7a72', K: '#ffcb4f', k: '#b8862a' } as Record<string, string>

const BOW_ART = ['RR.....RR', 'RHRR.RRHR', 'rRRRKRRRr', '.rr.K.rr.', '...R.R...', '..r...r..', '..r...r..']

export interface GarlandLamp {
  /** Левый столбец колбы (она 4 клетки шириной), клеток. */
  x: number
  /** Верх колбы. */
  y: number
  color: string
  /** Номер от края окна к центру: волна бежит одинаково по обеим нитям. */
  index: number
}

export interface GarlandArt {
  width: number
  body: HTMLCanvasElement
  lamps: GarlandLamp[]
}

/** Хеш столбца → 0..1: узор хвои одинаков при каждой перерисовке. */
const hash = (x: number) => {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function sprite(g: CanvasRenderingContext2D, art: string[], x: number, y: number, pal: Record<string, string>) {
  art.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const c = pal[row[dx]!]
      if (!c) continue
      g.fillStyle = c
      g.fillRect(x + dx, y + dy, 1, 1)
    }
  })
}

/** Центр ветки в столбце `x` нити (0 — внешний край). */
export function boughY(x: number, span: number): number {
  const local = ((x % span) + span) % span
  return TOP + 2 + catenaryDrop(local, span, SAG)
}

/** Левая нить: ветка, снег, банты, проводки; колбы — отдельно (они мигают). */
function drawStrand(g: CanvasRenderingContext2D, layout: GarlandLayout, ox: number, lamps: GarlandLamp[]) {
  const len = layout.spans * layout.span
  for (let x = 0; x <= len; x++) {
    const yc = Math.round(boughY(x, layout.span))
    const X = ox + x
    const r = hash(x + 17)
    // Ветка: тёмная сердцевина в 4 клетки, сверху — светлая хвоя (луна), снизу — свисающие иглы.
    g.fillStyle = PINE.core
    g.fillRect(X, yc - 1, 1, 4)
    g.fillStyle = PINE.mid
    if (x % 3 !== 0) g.fillRect(X, yc - 2, 1, 1)
    if (x % 3 === 1 || r > 0.8) {
      g.fillStyle = PINE.light
      g.fillRect(X, yc - 1, 1, 1)
    }
    g.fillStyle = PINE.deep
    g.fillRect(X, yc + 2, 1, 1)
    if (x % 2 === 0) g.fillRect(X, yc + 3, 1, 1)
    if (r < 0.22) g.fillRect(X, yc + 4, 1, 1)
    if (x % 4 === 1) {
      g.fillStyle = PINE.tip
      g.fillRect(X, yc - 3, 1, 1)
    } else if (x % 4 === 3 && r > 0.5) {
      g.fillStyle = PINE.mid
      g.fillRect(X, yc - 3, 1, 1)
    }
    // Снег на ветке: комья там, где сумма двух волн выше порога.
    const s = Math.sin(x / 3.3) + Math.sin(x / 7.9 + 1.7)
    if (s > 0.55) {
      g.fillStyle = SNOWC.hi
      g.fillRect(X, yc - 3, 1, 1)
      g.fillStyle = SNOWC.body
      g.fillRect(X, yc - 2, 1, 1)
      if (s > 1.25) {
        g.fillStyle = SNOWC.hi
        g.fillRect(X, yc - 4, 1, 1)
      }
    }
  }
  // Лампы: поровну в каждом пролёте, через одну чуть ниже — зеркально внутри пролёта.
  const per = Math.max(2, Math.round(layout.span / LAMP_STEP))
  let index = 0
  for (let sp = 0; sp < layout.spans; sp++) {
    for (let j = 0; j < per; j++) {
      const lx = Math.round(sp * layout.span + ((j + 0.5) * layout.span) / per)
      const yb = Math.round(boughY(lx, layout.span)) + 3
      const drop = j % 2 === 0 ? 1 : 2
      g.fillStyle = '#16241a'
      g.fillRect(ox + lx, yb, 1, drop)
      g.fillStyle = '#6b7862'
      g.fillRect(ox + lx - 1, yb + drop, 4, 1)
      g.fillStyle = '#3c4637'
      g.fillRect(ox + lx - 1, yb + drop + 1, 4, 1)
      lamps.push({ x: ox + lx - 1, y: yb + drop + 2, color: LAMP_COLORS[index % LAMP_COLORS.length]!, index })
      index++
    }
  }
  // Банты на креплениях.
  for (let sp = 0; sp <= layout.spans; sp++) {
    const ax = sp * layout.span
    sprite(g, BOW_ART, ox + ax - 4, TOP - 1, BOW)
  }
}

/** Ветка и банты обеих нитей на холсте шириной `width` клеток. */
export function buildGarland(layout: GarlandLayout, width: number): GarlandArt {
  const pad = 6
  const len = layout.spans * layout.span
  const strand = document.createElement('canvas')
  strand.width = len + pad * 2 + 1
  strand.height = GARLAND_ROWS
  const sg = strand.getContext('2d')!
  const left: GarlandLamp[] = []
  drawStrand(sg, layout, pad, left)

  const body = document.createElement('canvas')
  body.width = width
  body.height = GARLAND_ROWS
  const g = body.getContext('2d')!
  g.imageSmoothingEnabled = false
  const at = layout.start - pad
  g.drawImage(strand, at, 0)
  // Зеркало: столбец c уходит в 2·axis − 1 − c.
  g.save()
  g.translate(layout.axis * 2, 0)
  g.scale(-1, 1)
  g.drawImage(strand, at, 0)
  g.restore()

  const lamps: GarlandLamp[] = []
  for (const l of left) {
    const x = l.x - pad + layout.start
    lamps.push({ ...l, x })
    lamps.push({ ...l, x: layout.axis * 2 - x - 4 })
  }
  return { width, body, lamps }
}

const BULB = ['.BB.', 'HBBB', 'HWBD', 'BBBD', 'BBDD', '.BD.']

function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const up = (c: number) => Math.round(c + (255 - c) * 0.65)
  return '#' + ((1 << 24) | (up((n >> 16) & 255) << 16) | (up((n >> 8) & 255) << 8) | up(n & 255)).toString(16).slice(1)
}

function shadeOf(hex: string): string {
  return dimColor(hex, 0.72)
}

/** Колбы: горящая — цвет с бликом, притухшая — тот же цвет в ночи. */
export function drawBulbs(g: CanvasRenderingContext2D, art: GarlandArt, t: number, still: boolean) {
  for (const l of art.lamps) {
    const p = still ? 1 : lampPower(l.index, t)
    // Лампа не гаснет до серого: притухшая — тот же цвет темнее, как настоящая на диммере.
    const k = 0.62 + 0.38 * Math.min(1, p / 0.75)
    const hot = p > 0.7 ? '#fffbe8' : dimColor(lighten(l.color), k)
    sprite(g, BULB, l.x, l.y, { B: dimColor(l.color, k), H: dimColor(lighten(l.color), k), W: hot, D: dimColor(shadeOf(l.color), k) })
  }
}

/** Ореол ламп на отдельном холсте (смешение «экран» в CSS): тёплый свет на шапке. */
export function drawGlow(g: CanvasRenderingContext2D, art: GarlandArt, t: number, still: boolean) {
  g.globalCompositeOperation = 'lighter'
  for (const l of art.lamps) {
    const p = still ? 0.85 : lampPower(l.index, t)
    halo(g, l.x + 1.5, l.y + 3, 10, l.color, Math.min(1.6, p * 1.7))
  }
  g.globalCompositeOperation = 'source-over'
}
