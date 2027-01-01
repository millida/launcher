import { glide, type GlideOpts, type Pose } from './play'

/**
 * Плита и рамка со ступенчатым углом, которые меняют размер в полёте. Обычный clip-path при растяжении тянет ступеньку
 * вместе с плитой, а анимировать его дорого. Здесь фигура собрана из частей: каждая только сдвигается и
 * тянется вдоль одной стороны, срез и толщина линии остаются точными на каждом кадре и нигде не рвутся.
 */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const UNIT = 100

export const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top, w: r.width, h: r.height }
}
export const inflate = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d })

export function withinRect(r: Rect, host: Rect, layout: { width: number; height: number; scrollX: number; scrollY: number; borderX: number; borderY: number }): Rect {
  const scaleX = host.w > 0 && layout.width > 0 ? host.w / layout.width : 1
  const scaleY = host.h > 0 && layout.height > 0 ? host.h / layout.height : 1
  return {
    x: (r.x - host.x) / scaleX + layout.scrollX - layout.borderX,
    y: (r.y - host.y) / scaleY + layout.scrollY - layout.borderY,
    w: r.w / scaleX,
    h: r.h / scaleY,
  }
}

type Part = { el: HTMLElement; pose(r: Rect): Partial<Pose> }

export class Shape {
  readonly el: HTMLElement
  private parts: Part[] = []
  private at: Rect | null = null

  constructor(cls: string) {
    this.el = document.createElement('div')
    this.el.className = 'mo-shape ' + cls
    this.el.setAttribute('aria-hidden', 'true')
  }

  protected part(cls: string, pose: Part['pose']): HTMLElement {
    const el = document.createElement('i')
    el.className = cls
    this.el.appendChild(el)
    this.parts.push({ el, pose })
    return el
  }

  get rect(): Rect | null {
    return this.at
  }

  /** Встать на место без движения. */
  place(r: Rect) {
    this.at = r
    for (const p of this.parts) void glide(p.el, p.pose(r), { ms: 0, hold: true })
  }

  /** Лететь туда из того места, где фигура сейчас (или из from). */
  fly(to: Rect, o: Omit<GlideOpts, 'from' | 'hold'> & { from?: Rect }): Promise<boolean> {
    this.at = to
    let last: Promise<boolean> = Promise.resolve(true)
    for (const p of this.parts) last = glide(p.el, p.pose(to), { ...o, from: o.from ? p.pose(o.from) : undefined, hold: true })
    return last
  }
}

/** Сплошная плита: крест из двух прямоугольников даёт ровно один уступ на каждом углу. */
export class Plate extends Shape {
  constructor(cls: string, n: number) {
    super('mo-plate ' + cls)
    this.part('mo-bar', (r) => ({ x: r.x, y: r.y + n, sx: r.w / UNIT, sy: Math.max(0, r.h - 2 * n) / UNIT }))
    this.part('mo-bar', (r) => ({ x: r.x + n, y: r.y, sx: Math.max(0, r.w - 2 * n) / UNIT, sy: r.h / UNIT }))
  }
}

/** Рамка: четыре уголка-ступеньки и четыре стороны между ними. n — срез, w — толщина линии. */
export class Ring extends Shape {
  constructor(cls: string, n: number, w: number) {
    super('mo-ring ' + cls)
    const c = n + w
    this.el.style.setProperty('--mo-n', n + 'px')
    this.el.style.setProperty('--mo-c', c + 'px')
    const right = (r: Rect) => r.x + r.w - c
    const low = (r: Rect) => r.y + r.h - c
    this.part('mo-corner tl', (r) => ({ x: r.x, y: r.y }))
    this.part('mo-corner tr', (r) => ({ x: right(r), y: r.y }))
    this.part('mo-corner bl', (r) => ({ x: r.x, y: low(r) }))
    this.part('mo-corner br', (r) => ({ x: right(r), y: low(r) }))
    const long = (len: number) => Math.max(0, len - 2 * c) / UNIT
    this.part('mo-bar', (r) => ({ x: r.x + c, y: r.y, sx: long(r.w), sy: w / UNIT }))
    this.part('mo-bar', (r) => ({ x: r.x + c, y: r.y + r.h - w, sx: long(r.w), sy: w / UNIT }))
    this.part('mo-bar', (r) => ({ x: r.x, y: r.y + c, sx: w / UNIT, sy: long(r.h) }))
    this.part('mo-bar', (r) => ({ x: r.x + r.w - w, y: r.y + c, sx: w / UNIT, sy: long(r.h) }))
  }
}
