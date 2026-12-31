import { useUi } from '../state/ui'
import { playUiSound, tapSound } from '../lib/uiSound'
import { growOn, motionLevel } from './level'
import { REST, after, glide } from './play'
import { onScreen } from './onScreen'
import { Ring, inflate, rectOf, withinRect, type Rect } from './plate'

/**
 * Одна рамка выбора на лаунчер: белая, ступенчатая. Не гаснет у одной плитки и не зажигается у другой, а перелетает.
 * Мышь, стрелки и геймпад ведут одну и ту же рамку; выбранная плитка чуть подрастает, соседи стоят на месте.
 * Рамка лежит в самом экране, поэтому прокручивается вместе с плитками без единой строчки кода.
 */

/** Сетки экрана «Сборки»: плитка в них — любой прямой ребёнок. */
const STRIPS = ['v8-grid', 'mb-grid', 'sv-grid', 'vz-grid', 'fy-grid', 'pt-grid', 'mf-grid'].map((c) => '.hub-grid.' + c)
/** Плитка — всё, что открывается целиком. `[data-tile]` — для экранов со своими карточками. */
export const TILE = [
  '.vz-card',
  '.ph-card:not(.skel-card)',
  '.ht',
  '.build-card',
  '.mr-gal',
  '.mr-row',
  '.mr-skin',
  '[data-tile]',
  ...STRIPS.map((s) => s + ' > :not(.skel-card):not(.srv-banner)'),
].join(',')

/** Кнопки, которые не плитки, но до которых стрелки и геймпад обязаны дойти: полка и верх лобби, «Играть» на сцене, карточки магазина и тарифы. Мышью рамка на них не встаёт. */
const STOP = ['.dk-hit', '.lst-i', '#playBtn', '.dk-chest', '.play-cancel', '.hst-play', '.lrec-slide > button', '.topbar.is-lobby .lb-btn', 'button.sic-pick', '.sic-buy', '.rp-case', '.pv-offer .pv-main'].join(',')

const FLY_MS = 160
/** Зазор между плиткой и рамкой и толщина линии. */
const GAP = 3
const LINE = 3
/** Плитка растёт не больше чем на столько с каждой стороны: вместе с рамкой это меньше зазора сетки (14 px). */
const GROW_PX = 5.5
const GROW = 1.06
/** Мышь ушла в зазор между плитками — рамка ждёт столько, прежде чем погаснуть. */
const LINGER_MS = 220

let cur: HTMLElement | null = null
let last: HTMLElement | null = null
let host: HTMLElement | null = null
let shown = false
let stopLinger: (() => void) | null = null
/** Выбирают стрелками, Tab или геймпадом. Мышь свою рамку уносит с собой, у клавиш рамка стоит, пока мышью не повели. */
let keys = false
let mouse = { x: 0, y: 0 }
/** Где мышь лежала, когда взялись за клавиши. Она вздрагивает на столе: рамку геймпада такое движение не гасит. */
let rest = mouse
const NUDGE_PX = 8
function byKeys() {
  keys = true
  rest = mouse
}
const rings = new Map<number, Ring>()
let ring: Ring | null = null
let seen: ResizeObserver | null = null
const subs = new Set<(el: HTMLElement | null) => void>()

/** Экран, который виден: лобби и «Сборки» остаются в документе скрытыми. */
export const activeScreen = (): HTMLElement | null => {
  // Страница из страницы (товар на сервере): выбор и «назад» — у верхней, она в документе последняя.
  const page = [...document.querySelectorAll<HTMLElement>('html[data-stage-page] .instance-page.vis')].pop()
  if (page) return page
  // Спрятанный экран React помечает display:none прямо на нём: спрашивать вёрстку в момент нажатия незачем.
  for (const s of document.querySelectorAll<HTMLElement>('.screen.on')) if (s.style.display !== 'none' && s.isConnected) return s
  return null
}

export const focusedTile = () => cur
export function onFocusTile(f: (el: HTMLElement | null) => void): () => void {
  subs.add(f)
  return () => void subs.delete(f)
}

const notchOf = (el: HTMLElement) => (parseFloat(getComputedStyle(el).getPropertyValue('--px-n')) === 5 ? 5 : 10)

/** Место плитки в экране в полный (уже выросший) размер, даже если она сейчас в пути. */
function spot(el: HTMLElement, box: HTMLElement, grow: number): Rect {
  const r = el.getBoundingClientRect()
  const k = parseFloat(getComputedStyle(el).scale) || 1
  const w = (r.width / k) * grow
  const h = (r.height / k) * grow
  return inflate(withinRect({
    x: r.left + (r.width - w) / 2,
    y: r.top + (r.height - h) / 2,
    w,
    h,
  }, rectOf(box), {
    width: box.offsetWidth,
    height: box.offsetHeight,
    scrollX: box.scrollLeft,
    scrollY: box.scrollTop,
    borderX: box.clientLeft,
    borderY: box.clientTop,
  }), GAP + LINE)
}

/** Плитки разделов в лобби подскакивают: растут до 1,3, герой виден целиком, подпись переезжает вправо (владелец 24.12.2026). */
const LEAP = 1.3
const leaps = (el: HTMLElement) => el.matches('.ht') && growOn()

let cap: HTMLElement | null = null

function showCap(el: HTMLElement) {
  if (!cap?.isConnected) {
    cap = document.createElement('div')
    cap.className = 'mo-cap'
    cap.setAttribute('aria-hidden', 'true')
    cap.append(document.createElement('b'), document.createElement('span'))
    document.getElementById('win')?.append(cap)
  }
  cap.children[0]!.textContent = el.querySelector('.ht-title')?.textContent ?? ''
  cap.children[1]!.textContent = el.dataset.cap ?? el.querySelector('.ht-sub')?.textContent ?? ''
  // Плитка могла быть уже в пути: место считаем от её обычного размера.
  const r = el.getBoundingClientRect()
  const k = parseFloat(getComputedStyle(el).scale) || 1
  const w = r.width / k
  cap.style.translate = `${Math.round(r.left + w * LEAP + 16)}px ${Math.round(r.top + r.height / 2 - 24)}px`
  cap.classList.add('on')
}

function growOf(el: HTMLElement): number {
  if (leaps(el)) return LEAP
  if (!growOn() || el.matches('.bc, .mr-row')) return 1
  const big = Math.max(el.offsetWidth, el.offsetHeight)
  return big > 0 ? 1 + Math.min(GROW - 1, (2 * GROW_PX) / big) : 1
}

/** Плитка в ленте, которая листается вбок, уехала за край ленты — рамке там не место. */
function clipped(el: HTMLElement): boolean {
  for (let p = el.parentElement; p && p !== host; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 1) continue
    const o = getComputedStyle(p).overflowX
    if (o === 'visible' || o === 'clip') continue
    const a = el.getBoundingClientRect()
    const b = p.getBoundingClientRect()
    if (a.left < b.left - 8 || a.right > b.right + 8) return true
  }
  return false
}

function hide(ms = 90) {
  if (!shown || !ring) return
  shown = false
  void glide(ring.el, { o: 0 }, { ms, hold: true })
}

function show(el: HTMLElement, grow = growOf(el)) {
  // Верх лобби лежит рядом с экраном: рамка всё равно в экране, лобби не листается.
  const scr = el.closest<HTMLElement>('.screen') ?? activeScreen()
  if (!scr) return
  // У плиток разделов рамка своя, позади героя: летящая прошла бы у него поперёк лица.
  if (el.matches('.ht')) return hide(60)
  const n = notchOf(el)
  let next = rings.get(n)
  if (!next) rings.set(n, (next = new Ring('mo-focus', n, LINE)))
  const same = ring === next && host === scr && shown
  if (ring && ring !== next) hide(60)
  ring = next
  if (host !== scr || !next.el.isConnected) {
    host = scr
    scr.appendChild(next.el)
    seen?.disconnect()
    seen = new ResizeObserver(resync)
    seen.observe(scr)
  }
  if (clipped(el)) return hide(60)
  const to = spot(el, scr, grow)
  if (same && motionLevel() !== 'off') void next.fly(to, { ms: FLY_MS })
  else {
    // Рамки на экране не было — она садится на плитку, а не прилетает издалека.
    if (motionLevel() === 'full') void next.fly(to, { ms: FLY_MS, from: inflate(to, 6) })
    else next.place(to)
    void glide(next.el, REST, { from: { o: 0 }, ms: 90 })
  }
  shown = true
}

/** Раскладка сдвинулась (пришли данные, окно потянули) — рамка на месте плитки, без полёта. */
function resync() {
  if (!cur || !shown || !ring || !host) return
  if (!cur.isConnected || !onScreen(cur)) return setFocus(null)
  if (clipped(cur)) return hide(60)
  ring.place(spot(cur, host, growOf(cur)))
}

export function setFocus(el: HTMLElement | null, sound = true) {
  stopLinger?.()
  stopLinger = null
  if (el && !el.isConnected) el = null
  if (el === cur) {
    if (el && !shown) show(el)
    return
  }
  const was = cur
  cur = el
  // Сначала все размеры, потом записи: вперемешку браузер пересчитывал вёрстку ленты по три раза на каждую плитку.
  if (el && leaps(el)) showCap(el)
  else cap?.classList.remove('on')
  if (!el) {
    was?.removeAttribute('data-ps')
    hide()
  } else {
    last = el
    const grow = growOf(el)
    show(el, grow)
    was?.removeAttribute('data-ps')
    el.style.setProperty('--ps-s', String(grow))
    el.setAttribute('data-ps', 'focus')
    if (sound) playUiSound('focus')
  }
  subs.forEach((f) => f(el))
}

/** Рамку спрятать сразу: смена экрана, страница полетела из плитки. */
export function dropFocus() {
  if (shown) hide(0)
  setFocus(null)
  last = null
}

/** Вернулись на экран: стрелки продолжат с той же плитки. Рамку на неё ставим, только если выбирают клавишами. */
export function refocus(el: HTMLElement) {
  if (keys) setFocus(el, false)
  else last = el
}

// ---------- стрелки и геймпад ----------

type Dir = 'left' | 'right' | 'up' | 'down'

const blocked = () => !!document.querySelector('.modal-bg.vis:not(.instance-page), .v8-ov, [role="dialog"][aria-modal="true"]')

function tilesInView(): HTMLElement[] {
  const scr = activeScreen()
  if (!scr) return []
  const found = Array.from(scr.querySelectorAll<HTMLElement>(TILE + ',' + STOP))
  if (scr.id === 's-play') found.push(...document.querySelectorAll<HTMLElement>('.topbar.is-lobby .lb-btn'))
  return found.filter((t) => {
    if (!onScreen(t)) return false
    const r = t.getBoundingClientRect()
    return r.width > 20 && r.height > 20 && r.bottom > 40 && r.top < window.innerHeight
  })
}

function move(dir: Dir): boolean {
  if (blocked()) return false
  const all = tilesInView()
  if (!all.length) return false
  byKeys()
  const act = document.activeElement
  const was = cur?.isConnected ? cur : last?.isConnected && onScreen(last) ? last : act instanceof HTMLElement && act.matches(TILE + ',' + STOP) ? act : null
  // Выбранное уехало за край окна (колесом, кнопкой «вверх») — начинаем с того, что видно.
  const from = was && all.includes(was) ? was : null
  // Первое нажатие: в лобби — «Играть», на экране со сценой — сборка, в остальных — первая плитка.
  let next: HTMLElement | null = from ? null : (all.find((t) => t.id === 'playBtn') ?? all.find((t) => t.dataset.stage) ?? all[0]!)
  if (from) {
    const f = from.getBoundingClientRect()
    let best = Infinity
    for (const t of all) {
      if (t === from || from.contains(t) || t.contains(from)) continue
      const r = t.getBoundingClientRect()
      // Ряд сборок лежит на своей плите: вбок с плиты — на соседа, а в ряд — вниз.
      if ((dir === 'left' || dir === 'right') && r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom) continue
      const dx = r.left + r.width / 2 - (f.left + f.width / 2)
      const dy = r.top + r.height / 2 - (f.top + f.height / 2)
      const flat = dir === 'left' || dir === 'right'
      const along = dir === 'right' ? dx : dir === 'left' ? -dx : dir === 'down' ? dy : -dy
      if (along < 12) continue
      const off = flat ? Math.abs(dy) : Math.abs(dx)
      // На одной линии — сосед; в стороне — почти не сосед. Далеко вбок по высоте не прыгаем: «вправо» с «Играть» не ведёт в шапку.
      const level = flat ? Math.min(r.bottom, f.bottom) - Math.max(r.top, f.top) > 8 : Math.min(r.right, f.right) - Math.max(r.left, f.left) > 8
      if (flat && !level && off > along * 2) continue
      const score = along + (level ? off * 0.5 : off * 2.5 + 120)
      if (score < best) {
        best = score
        next = t
      }
    }
  }
  const still = motionLevel() === 'off'
  if (!next) {
    // За краем окна плиток нет — страница едет на строку, следующая плитка встанет в кадр.
    if (dir !== 'down' && dir !== 'up') return false
    const box = document.querySelector<HTMLElement>('.content')
    box?.scrollBy({ top: (dir === 'down' ? 1 : -1) * Math.round(window.innerHeight * 0.4), behavior: still ? 'auto' : 'smooth' })
    return !!box
  }
  setFocus(next)
  next.focus({ preventScroll: true })
  // Кнопка не из <button> фокус не берёт, и Enter нажал бы прежнюю.
  if (document.activeElement !== next) {
    next.tabIndex = -1
    next.focus({ preventScroll: true })
  }
  next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: still ? 'auto' : 'smooth' })
  return true
}

function choose(): boolean {
  if (!cur?.isConnected || blocked()) return false
  cur.click()
  return true
}

function back() {
  // Поверх открыто окно — «назад» закрывает его, как Esc, а не листает экран под ним.
  if (blocked()) return void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  // Стрелка открытой страницы, а не погашенного экрана под ней.
  const b = activeScreen()?.querySelector<HTMLElement>('#bsClose, .tb-back') ?? document.querySelector<HTMLElement>('.topbar .tb-back')
  if (b?.offsetParent) b.click()
  else if (useUi.getState().screen !== 'play') useUi.getState().setScreen('play')
}

const ARROWS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
  const t = e.target as HTMLElement | null
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.('[role="slider"], [role="listbox"]:not(.vz-grid)'))) return
  const dir = ARROWS[e.key]
  if (dir) {
    if (move(dir)) e.preventDefault()
    return
  }
  // Enter на кнопке с фокусом нажмёт её сам; под мышью фокуса нет, а не-кнопку браузер не нажимает — делаем за них.
  if (e.key === 'Enter' && cur && (!t || t === document.body || (t === cur && !/^(BUTTON|A)$/.test(t.tagName))) && choose()) e.preventDefault()
}

let padTimer = 0
let padHeld: Dir | null = null
let padNext = 0
const padDown: Record<number, boolean> = {}

function padTick() {
  const p = Array.from(navigator.getGamepads?.() ?? []).find(Boolean)
  if (!p) {
    window.clearInterval(padTimer)
    padTimer = 0
    return
  }
  const b = (i: number) => !!p.buttons[i]?.pressed
  let dir: Dir | null = b(14) ? 'left' : b(15) ? 'right' : b(12) ? 'up' : b(13) ? 'down' : null
  const ax = p.axes[0] || 0
  const ay = p.axes[1] || 0
  if (!dir && Math.max(Math.abs(ax), Math.abs(ay)) > 0.6) dir = Math.abs(ax) > Math.abs(ay) ? (ax < 0 ? 'left' : 'right') : ay < 0 ? 'up' : 'down'
  const now = performance.now()
  if (dir !== padHeld) {
    padHeld = dir
    padNext = now + 380
    if (dir) move(dir)
  } else if (dir && now >= padNext) {
    padNext = now + 130
    move(dir)
  }
  for (const [i, fn] of [[0, choose], [1, back]] as const) {
    const down = b(i)
    if (down && !padDown[i]) fn()
    padDown[i] = down
  }
}

const startPad = () => void (padTimer ||= window.setInterval(padTick, 16))

/** Лента едет под мышью — рамка ждёт: перебор плиток по пути занимал поток, а выбирать на ходу некого. */
const SCROLL_REST_MS = 120
let scrolledAt = -SCROLL_REST_MS

/** Мышь ушла с плитки. На экране со сценой остаётся сама сцена (stage/HubStage), рамка и рост уходят с любого. */
function leave() {
  if (cur && !keys) stopLinger ??= after(LINGER_MS, () => setFocus(null))
}

export function initFocus() {
  const tileAt = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>(TILE) : null)
  // Только настоящее движение мыши: границы, которые браузер досылает после прокрутки, рамку не уводят.
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      mouse = { x: e.clientX, y: e.clientY }
      if (performance.now() - scrolledAt < SCROLL_REST_MS) return
      if (keys && Math.hypot(mouse.x - rest.x, mouse.y - rest.y) < NUDGE_PX) return
      keys = false
      const el = tileAt(e)
      if (el) setFocus(el)
      else leave()
    },
    { capture: true, passive: true },
  )
  // Мышь ушла из окна: движения больше не придёт, и рамка стояла бы на плитке до следующего захода.
  document.documentElement.addEventListener('mouseleave', leave)
  document.addEventListener('focusin', (e) => {
    const el = tileAt(e)
    if (el && el === e.target && el.matches(':focus-visible')) {
      byKeys()
      setFocus(el)
    }
    // Tab ушёл с плитки или кнопки дальше — рамка не остаётся там, где фокуса уже нет.
    else if (cur && e.target !== cur && cur.matches(STOP)) setFocus(null)
  })
  document.addEventListener('keydown', onKey, true)
  document.addEventListener(
    'click',
    (e) => {
      if (!tileAt(e)) return
      tapSound('select')
      // Плитка открыла страницу на своём же экране и спряталась под ней — рамка не остаётся висеть поверх.
      for (const ms of [60, 320]) after(ms, () => cur && !onScreen(cur) && dropFocus())
    },
    true,
  )
  // Лента листается вбок — рамка едет за своей плиткой, без догоняющей анимации.
  document.addEventListener('scroll', () => (scrolledAt = performance.now()), { capture: true, passive: true })
  document.addEventListener('scroll', (e) => void (cur && e.target instanceof HTMLElement && e.target !== host && e.target.contains(cur) && !e.target.contains(host) && resync()), { capture: true, passive: true })
  window.addEventListener('gamepadconnected', startPad)
  if (Array.from(navigator.getGamepads?.() ?? []).some(Boolean)) startPad()
}
