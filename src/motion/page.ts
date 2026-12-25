import { spring } from './curve'
import { TILE, activeScreen, dropFocus, refocus } from './focus'
import { motionLevel } from './level'
import { REST, adopt, after, canAnimate, fadeIn, glide, motionNow, settle } from './play'
import { Plate, rectOf, type Rect } from './plate'
import { onScreen } from './Under'

/**
 * Плитка раскрывается в страницу и складывается обратно в ту же плитку. Летят три вещи: плита (фон шапки),
 * обложка и заголовок; остальное содержимое поднимается следом. Нажали «Назад» на полпути — всё поворачивает
 * с того места, где было.
 */
const OPEN_MS = 300
const FOLD_MS = 200
/** Плита почти на месте: под ней уже стоит настоящая шапка, плита тает. */
const REVEAL_MS = 130
/** Нажатие старше этого страницу не открывало — лететь неоткуда. */
const FRESH_MS = 1500

interface Origin {
  tile: HTMLElement
  art: HTMLElement | null
  title: HTMLElement | null
  at: number
  tileRect: Rect
  artRect: Rect | null
  titleRect: Rect | null
  titlePx: number
}

const area = (r: Rect) => Math.max(0, r.w) * Math.max(0, r.h)
const cross = (a: Rect, b: Rect): Rect => {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
}

/** Обложка плитки: свой значок материала, иначе самая крупная видимая картинка. */
function artOf(tile: HTMLElement): HTMLElement | null {
  const own = tile.querySelector<HTMLElement>('.mr-gal-icon img, .mr-icon img')
  if (own) return own
  let best: HTMLElement | null = null
  let size = 400
  for (const el of tile.querySelectorAll<HTMLElement>('img, canvas, video')) {
    const s = area(cross(rectOf(el), rectOf(tile)))
    if (s > size && getComputedStyle(el).opacity !== '0') {
      best = el
      size = s
    }
  }
  return best
}

const titleOf = (tile: HTMLElement) => tile.querySelector<HTMLElement>('.mr-gal-title, .mr-title, .ht-title, .ph-card-body b, b')

function measure(tile: HTMLElement): Origin {
  const art = artOf(tile)
  const title = titleOf(tile)
  const tileRect = rectOf(tile)
  return {
    tile,
    art,
    title,
    at: motionNow(),
    tileRect,
    artRect: art ? cross(rectOf(art), tileRect) : null,
    titleRect: title ? rectOf(title) : null,
    titlePx: title ? parseFloat(getComputedStyle(title).fontSize) || 14 : 14,
  }
}

/** Картинка, которая меняет кадрировку на лету: рамка едет от прямоугольника к прямоугольнику, рисунок в ней не тянется. */
class Cover {
  readonly el = document.createElement('div')
  private pic = document.createElement('canvas')
  private ratio = 1
  private from: Rect = { x: 0, y: 0, w: 1, h: 1 }
  private to = this.from
  private run: Animation | null = null
  private ms = 0

  private constructor() {
    this.el.className = 'mo-cover'
    this.el.appendChild(this.pic)
  }

  /** Копия рисуется сразу с картинки плитки: она уже раскодирована, пустого кадра не бывает. */
  static of(src: HTMLElement): Cover | null {
    const img = src as HTMLImageElement & HTMLVideoElement & HTMLCanvasElement
    const w = img.naturalWidth || img.videoWidth || img.width
    const h = img.naturalHeight || img.videoHeight || img.height
    if (!w || !h || (img instanceof HTMLImageElement && !img.complete)) return null
    const c = new Cover()
    const k = Math.min(1, 480 / Math.max(w, h))
    c.pic.width = Math.max(1, Math.round(w * k))
    c.pic.height = Math.max(1, Math.round(h * k))
    c.ratio = w / h
    try {
      c.pic.getContext('2d')!.drawImage(img, 0, 0, c.pic.width, c.pic.height)
    } catch {
      return null
    }
    return c
  }

  private at(p: number): Rect {
    const k = spring.at(p)
    const l = (a: number, b: number) => a + (b - a) * k
    return { x: l(this.from.x, this.to.x), y: l(this.from.y, this.to.y), w: Math.max(1, l(this.from.w, this.to.w)), h: Math.max(1, l(this.from.h, this.to.h)) }
  }

  now(): Rect {
    return this.run && this.ms ? this.at(Math.min(1, Number(this.run.currentTime ?? 0) / this.ms)) : this.to
  }

  fly(from: Rect, to: Rect, ms: number) {
    this.from = from
    this.to = to
    this.ms = ms
    // Размер вёрстки — по месту прилёта: на посадке картинка и ступеньки угла один в один.
    const base = { w: Math.max(1, to.w), h: Math.max(1, to.h) }
    Object.assign(this.el.style, { width: base.w + 'px', height: base.h + 'px', translate: to.x + 'px ' + to.y + 'px' })
    const outer: Keyframe[] = []
    const inner: Keyframe[] = []
    for (let i = 0; i <= 22; i++) {
      const p = Math.pow(i / 22, 1.5)
      const r = this.at(p)
      const iw = Math.max(r.w, r.h * this.ratio)
      const ih = iw / this.ratio
      const sx = r.w / base.w
      const sy = r.h / base.h
      outer.push({ offset: p, translate: r.x + 'px ' + r.y + 'px', scale: sx + ' ' + sy })
      inner.push({ offset: p, translate: (r.w - iw) / 2 / sx + 'px ' + (r.h - ih) / 2 / sy + 'px', scale: iw / sx / this.pic.width + ' ' + ih / sy / this.pic.height })
    }
    const end = inner[inner.length - 1]!
    this.pic.style.translate = String(end.translate)
    this.pic.style.scale = String(end.scale)
    this.run?.cancel()
    this.run = canAnimate ? this.el.animate(outer, { duration: ms, fill: 'backwards' }) : null
    if (this.run) adopt(this.run)
    if (canAnimate) adopt(this.pic.animate(inner, { duration: ms, fill: 'backwards' }))
  }
}

interface Hero {
  /** Куда вырастает плита. */
  box: HTMLElement
  icon: HTMLElement | null
  h1: HTMLElement | null
  /** Всё, что поднимается следом. */
  rest: HTMLElement[]
  color: string
}

function heroOf(hero: HTMLElement): Hero {
  const page = hero.closest<HTMLElement>('.instance-page')
  const box = page ?? hero
  const kids = page ? [] : (Array.from(hero.parentElement?.children ?? []) as HTMLElement[]).filter((x) => x !== hero && x instanceof HTMLElement)
  return {
    box,
    icon: hero.querySelector<HTMLElement>('.ci-icon, .inst-icon'),
    h1: hero.querySelector<HTMLElement>('h1, h2'),
    rest: kids,
    color: getComputedStyle(box).backgroundColor,
  }
}

interface Flight {
  start: number
  plate: Plate
  cover: Cover | null
  title: HTMLElement | null
  stop: (() => void)[]
  end(): void
}

let origin: Origin | null = null
const trail: Origin[] = []
const keepOrigin = (o: Origin) => {
  trail.push(o)
  if (trail.length > 8) trail.shift()
}
/** Экран сняли — плитки его держать нельзя: одна такая не отпускала из памяти весь снятый экран. */
export function forgetLostTiles() {
  for (let i = trail.length - 1; i >= 0; i--) if (!trail[i]!.tile.isConnected) trail.splice(i, 1)
  if (origin && !origin.tile.isConnected) origin = null
}
let air: HTMLElement | null = null
let flight: Flight | null = null
/** Шапку сняли; если в том же обновлении встала новая — это замена заглушки, а не закрытие. */
let leaving: { hero: HTMLElement; box: Rect; icon: Rect | null; h1: Rect | null; font: CSSStyleDeclaration | null; text: string; color: string; screen: string } | null = null

function sky(): HTMLElement {
  if (!air?.isConnected) {
    air = document.createElement('div')
    air.className = 'mo-air'
    air.setAttribute('aria-hidden', 'true')
    document.body.appendChild(air)
  }
  return air
}

function endFlight() {
  const f = flight
  flight = null
  if (!f) return
  f.stop.forEach((s) => s())
  f.end()
  f.plate.el.remove()
  f.cover?.el.remove()
  f.title?.remove()
}

function titleClone(text: string, font: CSSStyleDeclaration, r: Rect): HTMLElement {
  const el = document.createElement('b')
  el.className = 'mo-title'
  el.textContent = text
  Object.assign(el.style, {
    left: r.x + 'px',
    top: r.y + 'px',
    width: Math.ceil(r.w) + 2 + 'px',
    font: font.font,
    letterSpacing: font.letterSpacing,
    color: font.color,
    textTransform: font.textTransform,
  })
  return el
}

/** Поза заголовка-копии, при которой он лежит на подписи плитки. */
const onTile = (o: Origin, h: Rect, px: number) => {
  const k = o.titlePx / px
  return o.titleRect ? { x: o.titleRect.x - h.x, y: o.titleRect.y - h.y, sx: k, sy: k } : { x: 0, y: 0, sx: 1, sy: 1 }
}

/** Настоящая шапка под летящей: видна с REVEAL_MS, её обложка и заголовок — с посадки. */
function dress(h: Hero, f: Flight) {
  const t = motionNow() - f.start
  if (t < OPEN_MS) {
    void glide(h.box, REST, { from: { o: 0 }, ms: 10, delay: Math.max(0, REVEAL_MS - t) })
    const own = [f.cover ? h.icon : null, f.title ? h.h1 : null].filter((x): x is HTMLElement => !!x)
    own.forEach((x) => (x.style.visibility = 'hidden'))
    f.stop.push(() => own.forEach((x) => (x.style.visibility = '')))
  }
  const seen = h.rest.filter((x) => x.getBoundingClientRect().top < window.innerHeight).slice(0, 4)
  seen.forEach((x) => t < OPEN_MS && void glide(x, REST, { from: { o: 0, y: 22 }, ms: 240, delay: Math.max(0, 70 - t) }))
}

/** Страница встала. Меряем её до первой отрисовки, но после эффектов родителей: прокрутку вверх ставят они. */
export function land(hero: HTMLElement) {
  const swap = leaving !== null
  leaving = null
  queueMicrotask(() => hero.isConnected && landNow(hero, swap))
}

function landNow(hero: HTMLElement, swap: boolean) {
  const h = heroOf(hero)
  if (swap && flight) return dress(h, flight)
  const o = origin && motionNow() - origin.at < FRESH_MS ? origin : null
  origin = null
  // Шаг назад внутри страницы (мастер, новость → список): лететь неоткуда, новая просто проявляется.
  if (swap && !o) return h.box.classList.contains('instance-page') ? void fadeIn(h.box) : undefined
  endFlight()
  if (h.box.classList.contains('instance-page')) return riseFromStage(h, o)
  dropFocus()
  if (o) keepOrigin(o)
  if (motionLevel() === 'off') return void fadeIn(h.box)
  if (!o || !area(o.tileRect)) {
    void glide(h.box, REST, { from: { o: 0, y: h.rest.length ? 14 : 0 }, ms: 200 })
    h.rest.slice(0, 3).forEach((x) => void glide(x, REST, { from: { o: 0, y: 22 }, ms: 240, delay: 40 }))
    return
  }
  const box = rectOf(h.box)
  const plate = new Plate('mo-lift', 10)
  plate.el.style.color = h.color
  const cover = o.art && o.artRect && area(o.artRect) > 0 && h.icon ? Cover.of(o.art) : null
  const h1 = h.h1
  const r1 = h1 ? rectOf(h1) : null
  const font = h1 ? getComputedStyle(h1) : null
  const title = h1 && r1 && font && o.titleRect ? titleClone(h1.textContent ?? '', font, r1) : null
  sky().append(plate.el, ...(cover ? [cover.el] : []), ...(title ? [title] : []))
  const f: Flight = { start: motionNow(), plate, cover, title, stop: [], end: () => {} }
  flight = f
  void plate.fly(box, { from: o.tileRect, ms: OPEN_MS - 20 })
  void glide(plate.el, { o: 0 }, { from: { o: 1 }, ms: 90, delay: REVEAL_MS + 20, hold: true })
  if (cover) {
    cover.fly(o.artRect!, rectOf(h.icon!), OPEN_MS + 40)
    void glide(cover.el, { o: 0 }, { from: { o: 1 }, ms: 70, delay: OPEN_MS - 30, hold: true })
  }
  if (title) void glide(title, REST, { from: onTile(o, r1!, parseFloat(font!.fontSize) || 28), ms: OPEN_MS + 40, curve: 'spring' })
  dress(h, f)
  // Обложка тает уже над настоящей: показываем её чуть раньше, чем снимаем копию.
  f.stop.push(after(OPEN_MS - 40, () => h.icon && (h.icon.style.visibility = '')))
  f.stop.push(after(OPEN_MS + 45, () => flight === f && endFlight()))
}

/** Название и предмет «на сцене»: у экрана они в .hst, у страницы — в её шапке. */
interface Pose2 {
  at: number
  title: Rect
  px: number
  text: string
  icon: Rect | null
}
let staged: Pose2 | null = null

function stagePose(): Pose2 | null {
  // Экраны остаются в документе скрытыми, и сцена у каждого своя: берём ту, что видна.
  const host = activeScreen()?.querySelector<HTMLElement>('[data-stage-host]')
  const h = host?.querySelector<HTMLElement>('.hst-t')
  if (!h || !onScreen(h)) return null
  const icon = host!.querySelector<HTMLElement>('.hst-obj')
  return { at: motionNow(), title: rectOf(h), px: parseFloat(getComputedStyle(h).fontSize) || 52, text: h.textContent ?? '', icon: icon ? rectOf(icon) : null }
}

/** Элемент едет на своё место оттуда, где стоял его двойник: тот же текст, другой размер. */
function travel(el: HTMLElement, from: Rect, k: number, ms: number) {
  const to = rectOf(el)
  el.style.transformOrigin = '0 0'
  void glide(el, REST, { from: { x: from.x - to.x, y: from.y - to.y, sx: k, sy: k }, ms, curve: 'spring' })
}

/**
 * Страница (сборка, сервер, друг) не «открывается»: сцена остаётся, название и предмет переезжают наверх, ряд плиток
 * уходит, снизу поднимается содержимое. Нажали не ту плитку, что на сцене, — название летит с самой плитки. Открыли не
 * с плитки (поиск, ссылка) — лететь неоткуда, страница проявляется.
 */
function riseFromStage(h: Hero, o: Origin | null) {
  dropFocus()
  if (o) keepOrigin(o)
  const body = h.box.querySelector<HTMLElement>('.inst-body')
  const acts = h.box.querySelector<HTMLElement>('.v8-head-act')
  const same = staged && motionNow() - staged.at < FRESH_MS && h.h1?.textContent === staged.text ? staged : null
  staged = null
  if (motionLevel() === 'off' || (!o && !same)) return void fadeIn(h.box)
  const title = same?.title ?? o?.titleRect
  if (h.h1 && title) travel(h.h1, title, (same?.px ?? o!.titlePx) / (parseFloat(getComputedStyle(h.h1).fontSize) || 44), OPEN_MS)
  const icon = same ? same.icon : o?.artRect
  if (h.icon && icon) travel(h.icon, icon, icon.h / Math.max(1, rectOf(h.icon).h), OPEN_MS)
  if (acts) void glide(acts, REST, { from: { o: 0 }, ms: 160, delay: 90 })
  const line = h.box.querySelector<HTMLElement>('.v8-head-line')
  if (line) void glide(line, REST, { from: { o: 0 }, ms: 140, delay: 130 })
  // Название пролетает там, где стоят вкладки: содержимое ждёт, пока оно встанет.
  if (body) void glide(body, REST, { from: { o: 0, y: 56 }, ms: 210, delay: 110 })
}

/** «Назад»: название и предмет спускаются на сцену, ряд плиток возвращается снизу. */
function sinkToStage(was: NonNullable<typeof leaving>) {
  const o = trail.pop()
  const scr = activeScreen()
  if (!scr) return
  const host = scr.querySelector<HTMLElement>('[data-stage-host]')
  const h1 = host?.querySelector<HTMLElement>('.hst-t')
  const pane = host?.parentElement
  if (!pane || !h1 || !onScreen(h1) || motionLevel() === 'off') return void fadeIn(scr)
  if (h1.textContent === was.text && was.h1 && was.font) {
    travel(h1, was.h1, (parseFloat(was.font.fontSize) || 44) / (parseFloat(getComputedStyle(h1).fontSize) || 52), FOLD_MS)
    const icon = host!.querySelector<HTMLElement>('.hst-obj')
    if (icon && was.icon) travel(icon, was.icon, was.icon.h / Math.max(1, rectOf(icon).h), FOLD_MS)
  }
  for (const el of Array.from(pane.children) as HTMLElement[])
    if (el !== host && el.getBoundingClientRect().top < window.innerHeight) void glide(el, REST, { from: { o: 0, y: 56 }, ms: FOLD_MS })
  if (o?.tile.isConnected) after(FOLD_MS + 20, () => o.tile.isConnected && onScreen(o.tile) && refocus(o.tile))
}

/** Шапку снимают: запоминаем, где она стояла, и после обновления решаем, куда лететь. */
export function fold(hero: HTMLElement) {
  const h = heroOf(hero)
  leaving = {
    hero,
    box: rectOf(h.box),
    icon: h.icon ? rectOf(h.icon) : null,
    h1: h.h1 ? rectOf(h.h1) : null,
    font: h.h1 ? ({ ...pick(getComputedStyle(h.h1)) } as CSSStyleDeclaration) : null,
    text: h.h1?.textContent ?? '',
    color: h.color,
    screen: activeScreen()?.id ?? '',
  }
  queueMicrotask(foldNow)
}

const pick = (s: CSSStyleDeclaration) => ({ font: s.font, letterSpacing: s.letterSpacing, color: s.color, textTransform: s.textTransform, fontSize: s.fontSize })

function foldNow() {
  const was = leaving
  leaving = null
  if (!was) return
  if (was.hero.closest('.instance-page')) return sinkToStage(was)
  // Страницу могли открыть из страницы: складываемся в последнюю плитку, которая снова на экране.
  let o = trail.pop()
  while (o && !(o.tile.isConnected && onScreen(o.tile) && activeScreen()?.contains(o.tile))) o = trail.pop()
  const back = o ? measure(o.tile) : null
  const pane = back?.tile.closest<HTMLElement>('.hub-pane, .mr-cat-body, .screen') ?? null
  const seen = back && back.tileRect.y < window.innerHeight && back.tileRect.y + back.tileRect.h > 0
  if (!back || !seen || motionLevel() === 'off') {
    endFlight()
    if (pane) void fadeIn(pane)
    return
  }
  const prev = flight
  flight = null
  prev?.stop.forEach((s) => s())
  const plate = prev?.plate ?? new Plate('mo-lift', 10)
  plate.el.style.color = was.color
  settle(plate.el)
  const cover = prev?.cover ?? (back.art && back.artRect && was.icon ? Cover.of(back.art) : null)
  if (cover) settle(cover.el)
  const title = prev?.title ?? (was.h1 && was.font && back.titleRect ? titleClone(was.text, was.font, was.h1) : null)
  sky().append(plate.el, ...(cover ? [cover.el] : []), ...(title ? [title] : []))
  const f: Flight = { start: motionNow(), plate, cover, title, stop: [], end: () => {} }
  flight = f
  void plate.fly(back.tileRect, { from: prev ? undefined : was.box, ms: FOLD_MS })
  if (cover) cover.fly(prev ? cover.now() : was.icon!, back.artRect!, FOLD_MS)
  if (title && was.h1) void glide(title, onTile(back, was.h1, parseFloat(was.font!.fontSize) || 28), { ms: FOLD_MS, hold: true })
  if (pane) void glide(pane, REST, { from: { o: 0 }, ms: 160 })
  back.tile.style.visibility = 'hidden'
  f.end = () => {
    back.tile.style.visibility = ''
    refocus(back.tile)
  }
  f.stop.push(after(FOLD_MS, () => flight === f && endFlight()))
}

/** Куда нажали: с этой плитки (или со сцены) полетит страница, если она откроется. */
function remember(el: Element | null, key: boolean) {
  // Нажали на саму сцену — это вход в то, что на ней: летит сцена, а не плитка.
  if (el?.closest('[data-stage-host]')) {
    origin = null
    staged = stagePose()
    return
  }
  const tile = el?.closest<HTMLElement>(TILE)
  if (!tile || (key ? el !== tile : el!.closest('button, a, [role="button"], input') !== tile.closest('button, a, [role="button"]'))) return
  origin = measure(tile)
  staged = stagePose()
}

export function initPage() {
  document.addEventListener('click', (e) => remember(e.target instanceof Element ? e.target : null, false), true)
  // Плитки-не-кнопки открывают по Enter сами, без события click.
  document.addEventListener('keydown', (e) => e.key === 'Enter' && remember(e.target instanceof Element ? e.target : null, true), true)
}
