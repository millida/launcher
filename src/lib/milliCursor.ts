// Курсор Милли: ИИ-помощник сам берёт «мышку» и делает действие на экране.
// Пиксельная стрелка Millida летит к элементу кривой с замедлением у цели, «нажимает» (стрелка
// сжимается, цель проседает до .98) и делает НАСТОЯЩИЙ element.click(). Курсор игрока не отнимается:
// слой с pointer-events: none, «Пропустить» делает всё сразу, «Стоп» (и Esc) останавливает.
// В конце — «Было → стало» и «Вернуть», где есть как. Без свечений и шлейфов.
import '../styles/14-milli-cursor.css'
import { tx as t } from '../i18n'

export interface MilliStep {
  find: () => Element | null
  label: string
  action?: 'click'
  /** Ползунок: курсор берёт ручку и едет к этой доле дорожки (0…1), значение меняется по ходу. */
  slide?: number
}

export interface MilliRunOpts {
  /** «Было → стало»: считается до и после прогона. */
  before?: () => string
  after?: () => string
  undo?: () => void | Promise<void>
  /** Быстрый ход «тык-тык-тык»: перелёт 120–180 мс, клик 60 мс, пауза 20 мс. */
  fast?: boolean
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const FIND_MS = 1500
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// Пиксельная стрелка 12×17: o — тёмная обводка, g — зелёный Millida.
const ROWS = [
  'o...........', 'oo..........', 'ogo.........', 'oggo........', 'ogggo.......', 'oggggo......', 'ogggggo.....',
  'oggggggo....', 'ogggggggo...', 'oggggggggo..', 'ogggggoooo..', 'oggoggo.....', 'ogo.oggo....', 'oo..oggo....',
  'o....oggo...', '.....oggo...', '......oo....',
]
const ARROW = (() => {
  let r = ''
  ROWS.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '.') r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${c === 'o' ? '#0b1809' : '#5ec64d'}"/>`
    }),
  )
  return `<svg viewBox="0 0 12 17" aria-hidden="true">${r}</svg>`
})()

let layer: HTMLDivElement | null = null
let current: { dead: boolean; skip: boolean; finished: boolean } | null = null

function ensureLayer(): HTMLDivElement {
  if (!layer || !layer.isConnected) {
    layer = document.createElement('div')
    layer.className = 'mc-layer'
    document.body.appendChild(layer)
  }
  return layer
}

const center = (el: Element) => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

class Cursor {
  x: number
  y: number
  el: HTMLDivElement
  constructor(x: number, y: number) {
    this.x = x
    this.y = y
    this.el = document.createElement('div')
    this.el.className = 'mc-cur'
    this.el.innerHTML = ARROW + `<b>${t('Милли')}</b>`
    ensureLayer().appendChild(this.el)
    this.put(x, y)
  }
  put(x: number, y: number) {
    this.x = x
    this.y = y
    this.el.style.transform = `translate3d(${x - 2}px, ${y - 2}px, 0)`
  }
  /** Кубическая кривая, замедление у цели (ease-out), 90–200 мс. */
  move(x: number, y: number, o: { fast?: boolean; onStep?: (x: number, y: number) => void } = {}): Promise<void> {
    const x0 = this.x
    const y0 = this.y
    const dx = x - x0
    const dy = y - y0
    const d = Math.hypot(dx, dy)
    if (d < 2 || reduced()) {
      this.put(x, y)
      o.onStep?.(x, y)
      return Promise.resolve()
    }
    const T = o.fast ? Math.max(120, Math.min(180, d / 3.4)) : Math.max(90, Math.min(200, d / 2.6))
    const side = (Math.random() < 0.5 ? -1 : 1) * Math.min(60, d * 0.18)
    const nx = -dy / d
    const ny = dx / d
    const c1 = { x: x0 + dx * 0.3 + nx * side, y: y0 + dy * 0.3 + ny * side }
    const c2 = { x: x - dx * 0.12, y: y - dy * 0.12 }
    const t0 = performance.now()
    return new Promise((res) => {
      const step = (now: number) => {
        if (current?.dead) return res()
        let k = Math.min(1, (now - t0) / T)
        k = 1 - Math.pow(1 - k, 3)
        const u = 1 - k
        this.put(
          u * u * u * x0 + 3 * u * u * k * c1.x + 3 * u * k * k * c2.x + k * k * k * x,
          u * u * u * y0 + 3 * u * u * k * c1.y + 3 * u * k * k * c2.y + k * k * k * y,
        )
        o.onStep?.(this.x, this.y)
        if (k < 1) requestAnimationFrame(step)
        else res()
      }
      requestAnimationFrame(step)
    })
  }
  async press(target: Element, ms = 70) {
    this.el.classList.add('is-press')
    target.classList.add('mc-press')
    await wait(ms)
    this.el.classList.remove('is-press')
    target.classList.remove('mc-press')
  }
  remove() {
    this.el.style.opacity = '0'
    setTimeout(() => this.el.remove(), 140)
  }
}

/** Ждёт появления элемента до 1,5 с. */
async function waitFor(find: () => Element | null): Promise<Element | null> {
  const t0 = performance.now()
  for (;;) {
    const el = find()
    if (el) return el
    if (performance.now() - t0 > FIND_MS || current?.dead) return null
    await wait(40)
  }
}

/** Находит кнопку по тексту среди видимых (регистр и язык интерфейса не важны: передай несколько слов). */
export function byText(sel: string, ...words: string[]): () => Element | null {
  return () =>
    [...document.querySelectorAll(sel)].find((e) => {
      const tx = (e.textContent || '').toLowerCase()
      return words.some((w) => tx.includes(w.toLowerCase())) && (e as HTMLElement).offsetParent !== null
    }) || null
}

function showBar(title: string, total: number) {
  const bar = document.createElement('div')
  bar.className = 'mc-bar'
  bar.innerHTML = `<b></b><em></em><button class="btn sm secondary" data-nosound data-mc="skip">${t('Пропустить')}</button><button class="btn sm secondary" data-nosound data-mc="stop">${t('Стоп')}</button>`
  ;(bar.firstElementChild as HTMLElement).textContent = `${t('Милли')}: ${title}`
  bar.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-mc]')?.dataset.mc
    if (!current) return
    if (k === 'stop') current.dead = true
    if (k === 'skip') {
      current.skip = true
      current.dead = true
    }
  })
  document.body.appendChild(bar)
  const paint = (n: number) => ((bar.querySelector('em') as HTMLElement).textContent = `${n} ${t('из')} ${total}`)
  paint(0)
  return { bar, paint }
}

function showSummary(from: string, to: string, undo?: () => void | Promise<void>) {
  const sum = document.createElement('div')
  sum.className = 'mc-sum'
  const changed = from !== to
  sum.innerHTML = `<b>${changed ? t('Было → стало') : t('Ничего не поменялось')}</b>${
    changed ? `<div class="mc-diff"><s></s><span>→</span><i></i></div>` : ''
  }<div class="mc-row">${changed && undo ? `<button class="btn sm secondary" data-nosound data-mc="undo">${t('Вернуть')}</button>` : ''}<button class="btn sm primary" data-nosound data-mc="ok">${t('Готово')}</button></div>`
  if (changed) {
    ;(sum.querySelector('s') as HTMLElement).textContent = from
    ;(sum.querySelector('i') as HTMLElement).textContent = to
  }
  sum.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-mc]')?.dataset.mc
    if (k === 'undo') void Promise.resolve(undo?.()).then(() => sum.remove())
    if (k === 'ok') sum.remove()
  })
  document.body.appendChild(sum)
}

const ptr = (type: string, x: number, y: number) =>
  new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 })

/** Тянет ползунок настоящими pointer-событиями: ручка едет вместе с курсором, значение меняется по ходу. */
async function dragSlider(cur: Cursor, slider: Element, ratio: number, fast: boolean) {
  const track = slider.querySelector('.m-slider-track') || slider
  const r = track.getBoundingClientRect()
  const y = r.top + r.height / 2
  const thumb = slider.querySelector('.m-slider-thumb')
  const from = thumb ? center(thumb) : { x: r.left, y }
  await cur.move(from.x, y, { fast })
  cur.el.classList.add('is-press')
  try {
    track.dispatchEvent(ptr('pointerdown', from.x, y))
  } catch {}
  await cur.move(r.left + r.width * ratio, y, { fast, onStep: (x) => window.dispatchEvent(ptr('pointermove', x, y)) })
  window.dispatchEvent(ptr('pointerup', cur.x, y))
  cur.el.classList.remove('is-press')
}

/** Прогон: курсор идёт по шагам, каждый шаг — настоящий click по найденному элементу. */
export async function run(title: string, steps: MilliStep[], opts: MilliRunOpts = {}): Promise<void> {
  if (current && !current.finished) return
  document.querySelector('.mc-sum')?.remove()
  const state = { dead: false, skip: false, finished: false }
  current = state
  const from = opts.before?.() ?? ''
  const { bar, paint } = showBar(title, steps.length)
  const cur = new Cursor(innerWidth - 120, innerHeight - 110)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !state.finished) {
      state.dead = true
      e.stopImmediatePropagation()
    }
  }
  addEventListener('keydown', onKey, true)
  let done = 0
  try {
    for (const s of steps) {
      if (state.dead) break
      const el = await waitFor(s.find)
      if (!el || state.dead) break
      if (s.slide != null) {
        await dragSlider(cur, el, s.slide, !!opts.fast)
      } else {
        const p = center(el)
        await cur.move(p.x, p.y, { fast: opts.fast })
        if (state.dead) break
        await cur.press(el, opts.fast ? 60 : 70)
        ;(el as HTMLElement).click()
      }
      paint(++done)
      await wait(opts.fast ? 20 : 120)
    }
    if (state.skip) {
      // «Пропустить»: остальное — сразу, без полёта.
      for (const s of steps.slice(done)) {
        const el = await waitFor(s.find)
        if (!el) break
        if (s.slide == null) (el as HTMLElement).click()
        paint(++done)
        await wait(120)
      }
    }
  } finally {
    state.finished = true
    removeEventListener('keydown', onKey, true)
    cur.remove()
    bar.remove()
    await wait(300)
    showSummary(from, opts.after?.() ?? '', opts.undo)
  }
}

/** Сценарий «Милли ставит сборку»: Сборки → новая сборка → версия → Создать. */
export async function installBuildDemo() {
  const { useProfiles } = await import('../state/profiles')
  const { hasTauri } = await import('../ipc/tauri')
  const { deleteProfile } = await import('../ipc/commands')
  const names = () => useProfiles.getState().profiles.map((p) => p.name)
  const before = names()
  const count = () => {
    const n = names().length
    return `${n} ${t('сборок')}`
  }
  await run(
    t('ставлю сборку'),
    [
      { label: t('Сборки'), find: () => document.querySelector('.lnow-t') },
      { label: t('Новая сборка'), find: byText('.topbar button, .screen.on button', 'Новая сборка', 'New modpack', 'New build') },
      { label: t('Версия'), find: () => document.querySelector('#nbModal .nb2-ver:not(.on)') },
      { label: t('Создать'), find: () => document.querySelector('#nbCreate:not([disabled])') },
    ],
    {
      before: count,
      after: count,
      undo: async () => {
        const added = names().filter((n) => !before.includes(n))
        if (hasTauri()) for (const n of added) await deleteProfile(n).catch(() => {})
        useProfiles.setState((s) => ({ profiles: s.profiles.filter((p) => !added.includes(p.name)) }))
        if (hasTauri()) await useProfiles.getState().refresh()
      },
    },
  )
}


/** Сценарий «Милли настраивает игру»: одна стрелка тык-тык по настройкам, 10 изменений за 2–3 с. */
export async function tuneDemo() {
  const { useUi } = await import('../state/ui')
  const scr = () => [...document.querySelectorAll<HTMLElement>('.screen.on')].find((s) => s.offsetParent) ?? null
  const tabEl = (i: number) => scr()?.querySelectorAll<HTMLElement>('.set-tab')[i] || null
  const tglEl = (i: number) => scr()?.querySelectorAll<HTMLElement>('.tgl')[i] || null
  const sliderEl = (i: number) => scr()?.querySelectorAll<HTMLElement>('.m-slider')[i] || null
  const log: { tab: number; kind: 'tgl' | 'slider'; i: number; was: number }[] = []
  const tab = (n: number): MilliStep => ({ label: t('Вкладка'), find: () => tabEl(n), })
  const tgl = (n: number, tabIdx: number): MilliStep => ({
    label: t('Тумблер'),
    find: () => {
      const e = tglEl(n)
      if (e && !log.some((x) => x.kind === 'tgl' && x.tab === tabIdx && x.i === n)) log.push({ tab: tabIdx, kind: 'tgl', i: n, was: e.classList.contains('on') ? 1 : 0 })
      return e
    },
  })
  const slide = (n: number, tabIdx: number, to: number): MilliStep => ({
    label: t('Громкость'),
    slide: to,
    find: () => {
      const e = sliderEl(n)
      if (e && !log.some((x) => x.kind === 'slider' && x.i === n)) log.push({ tab: tabIdx, kind: 'slider', i: n, was: Number(e.getAttribute('aria-valuenow')) })
      return e
    },
  })
  const settingsOpen = useUi.getState().screen === 'settings'
  const steps: MilliStep[] = [
    ...(settingsOpen ? [] : [{ label: t('Настройки'), find: () => document.querySelector('[data-screen="settings"]') } as MilliStep]),
    tab(0), tgl(1, 0), tgl(8, 0), tgl(7, 0), tgl(2, 0), tgl(5, 0),
    tab(1), tgl(1, 1), slide(1, 1, 0.9),
    tab(2), tgl(1, 2), tgl(3, 2), tgl(4, 2),
  ]
  const total = steps.filter((x) => x.label === t('Тумблер') || x.slide != null).length
  await run(t('настраиваю игру'), steps, {
    fast: true,
    before: () => `0 ${t('изменений')}`,
    after: () => `${log.length} / ${total} ${t('изменений')}`,
    undo: async () => {
      for (const n of [...new Set(log.map((x) => x.tab))]) {
        tabEl(n)?.click()
        await wait(120)
        for (const x of log.filter((y) => y.tab === n)) {
          if (x.kind === 'tgl') {
            const e = tglEl(x.i)
            if (e && (e.classList.contains('on') ? 1 : 0) !== x.was) e.click()
          } else {
            const e = sliderEl(x.i)
            const track = e?.querySelector('.m-slider-track')
            if (e && track) {
              const mn = Number(e.getAttribute('aria-valuemin') || 0)
              const mx = Number(e.getAttribute('aria-valuemax') || 100)
              const r = track.getBoundingClientRect()
              const px = r.left + r.width * ((x.was - mn) / (mx - mn || 1))
              track.dispatchEvent(ptr('pointerdown', px, r.top + r.height / 2))
              window.dispatchEvent(ptr('pointerup', px, r.top + r.height / 2))
            }
          }
        }
      }
    },
  })
}

/** `?milli=build` при загрузке (только dev): запускает сценарий через 1,5 с — для показа. */
export function initMilliFromUrl() {
  if (!import.meta.env.DEV) return
  const mode = new URLSearchParams(location.search).get('milli')
  if (mode === 'build') setTimeout(() => void installBuildDemo(), 1500)
  if (mode === 'tune') setTimeout(() => void tuneDemo(), 1500)
}
