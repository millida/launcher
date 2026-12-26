import type { Scene } from '../lib/sceneArt'
import { motionLevel } from './level'
import { colorsOf } from './palette'
import { REST, after, glide } from './play'

/**
 * Задник во всё окно — про то, что выбрано. Картинка проявляется поверх прежней только раскодированной, поэтому
 * пустого кадра нет; прежняя снимается, когда новая встала. Меняется только непрозрачность: растущая картинка во всё окно перерисовывалась каждый кадр.
 * Цвет перетекает медленно (владелец 25.12.2026: «очень быстро отсвет меняется»): тень со своим тоном лежит внутри сцены и проявляется вместе с ней.
 */
const IN_MS = 700
/** Ушли от сцен к волне и обратно, лента встала в тень. */
const OUT_MS = 230
/** Мышь идёт по карточкам: фон ждёт, пока она остановится, и встаёт на последнюю выбранную. */
const GAP_MS = 150
/** Крупнее фон не бывает: огромная обложка держала десятки мегабайт и мешала прокрутке. */
const MAX_W = 1600

let box: HTMLElement | null = null
let top: { el: HTMLElement } | null = null
let asked = ''
let queued: (() => void) | null = null
let dusk: HTMLElement | null = null

export function mountScene(host: HTMLElement) {
  box = document.createElement('div')
  box.className = 'mo-scenes'
  dusk = document.createElement('i')
  dusk.className = 'mo-dusk'
  // Тень под сценами — для волны; у каждой сцены своя.
  host.append(dusk, box)
}

export const sceneOn = () => !!asked

/** Оттенок сцены — тёмный тон её главного цвета: им залиты низ и край под текстом. */
function inkOf(colors: string[]): string {
  const m = /hsl\((\d+) (\d+)%/.exec(colors[0] ?? '')
  return m ? `${m[1]} ${Math.min(46, Math.round(+m[2]! * 0.8))}%` : '220 24%'
}

/** Последние картинки раскодированными: лобби и «Сборки» показывают одну и ту же, возврат к плитке — тоже без ожидания. */
const KEEP = 5
const ready = new Map<string, Promise<HTMLImageElement>>()

function load(src: string): Promise<HTMLImageElement> {
  const hit = ready.get(src)
  if (hit) {
    ready.delete(src)
    ready.set(src, hit)
    return hit
  }
  const img = new Image()
  img.alt = ''
  img.draggable = false
  img.src = src
  const task = img.decode().then(() => img)
  ready.set(src, task)
  task.catch(() => ready.delete(src))
  if (ready.size > KEEP) ready.delete(ready.keys().next().value!)
  return task
}

/**
 * Тон сцены — подложкам вокруг неё: меню, плитки разделов, «Играть». Переменная ставится этим коробкам, а не корню:
 * на корне она заставляла браузер пересчитать стили всех десяти тысяч узлов — 90 мс на каждый выбор.
 */
const TINTED = '.topbar, .lb-me, .v8-tabs-nav, .lobby-left, .hst, .instance-shell, .screen [data-scene-tint]'
/** Без сцены на окне волна: подложки в её синеве. */
const WAVE_HUE = '228'
let hue = ''
const done = new WeakMap<Element, string>()

export function tint() {
  if (!hue) return
  for (const el of document.querySelectorAll<HTMLElement>(TINTED)) {
    if (done.get(el) === hue) continue
    done.set(el, hue)
    el.style.setProperty('--scene-h', hue)
  }
}

/** Картинка фона. Мягкая — уменьшена до пятен цвета: `filter: blur` на всё окно WebKit считает заново на каждый кадр. */
function picOf(img: HTMLImageElement, soft: boolean): HTMLElement {
  if (!soft && img.naturalWidth <= MAX_W) return img.cloneNode() as HTMLImageElement
  const w = soft ? 40 : MAX_W
  const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth))
  const small = drawn(img, w, h)
  return soft ? drawn(small, w * 8, h * 8) : small
}

function drawn(from: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  if (g) {
    g.imageSmoothingQuality = 'high'
    g.drawImage(from, 0, 0, w, h)
  }
  return c
}

export async function showScene(scene: Scene | null, now = false) {
  const src = scene?.src ?? ''
  // Та же картинка, но под плотным экраном, — другая сцена: тень у неё своя.
  const key = src + (scene?.dim ? '#dim' : '') + (scene?.soft ? '#soft' : '')
  if (!box) return
  queued?.()
  queued = null
  if (key === asked) return
  // Выбор среди карточек ждёт остановки мыши; первая сцена и уход к волне — сразу.
  if (scene && asked && !now) {
    queued = after(GAP_MS, () => {
      queued = null
      void showScene(scene, true)
    })
    return
  }
  asked = key
  const was = top
  if (!scene) {
    top = null
    hue = WAVE_HUE
    tint()
    if (was) void glide(was.el, { o: 0 }, { ms: OUT_MS, hold: true }).then(() => was.el.remove())
    return
  }
  try {
    const [img, ink] = await Promise.all([load(src), scene.ink ?? colorsOf(src).then(inkOf)])
    if (asked !== key) return
    const pic = picOf(img, !!scene.soft)
    const el = document.createElement('div')
    el.className = scene.dim ? 'mo-scene dim' : 'mo-scene'
    el.style.setProperty('--ink', ink)
    if (scene.at) pic.style.objectPosition = scene.at
    const scrim = document.createElement('i')
    scrim.className = 'mo-scrim'
    const shade = document.createElement('i')
    shade.className = 'mo-dusk'
    shade.style.opacity = String(deep)
    el.append(pic, scrim, shade)
    box.append(el)
    top = { el }
    hue = ink.split(' ')[0]!
    // Плашкам тон меняем посреди перехода: сразу — они вспыхивали новым цветом на прежнем фоне.
    const ms = motionLevel() === 'off' ? 100 : was ? IN_MS : OUT_MS
    if (was) after(ms / 2, () => asked === key && tint())
    else tint()
    await glide(el, REST, { from: { o: 0 }, ms })
    // Быстрый выбор: под верхним слоем могло накопиться несколько прежних.
    if (top?.el === el) for (const x of Array.from(box.children)) if (x !== el) x.remove()
  } catch {
    // Картинка не пришла — остаётся волна.
    if (asked === key) {
      asked = ''
      top = null
      was?.el.remove()
    }
  }
}

/** Лента уехала вверх — сцена уходит в тень, чтобы плитки читались, но видна: экран всё ещё про выбранное. */
const DUSK = 0.84
let deep = 0
export function setDusk(k: number, smooth = false) {
  if (!dusk) return
  const was = deep
  deep = Math.max(0, Math.min(1, k)) * DUSK
  for (const el of [dusk, ...(box?.querySelectorAll<HTMLElement>('.mo-dusk') ?? [])]) {
    el.style.opacity = String(deep)
    if (smooth && was !== deep && motionLevel() !== 'off') el.animate([{ opacity: was }, { opacity: deep }], { duration: OUT_MS, easing: 'linear' })
  }
}
