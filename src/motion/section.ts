import type { ScreenId } from '../state/ui'
import { activeScreen, dropFocus } from './focus'
import { motionLevel } from './level'
import { forgetLostTiles } from './page'
import { REST, after, fadeIn, glide, settle } from './play'

/**
 * Смена раздела. Старый экран уходит в тот же кадр, что и нажатие, — на композиторе, пока React рисует новый;
 * новый входит с той стороны, где его пункт в меню: заголовок, первый ряд, остальное. Пустого кадра между ними нет:
 * старый держится притушенным, пока новый не готов.
 */
const ORDER: ScreenId[] = ['play', 'playhub', 'builds', 'mods', 'servers', 'rubies', 'skins', 'premium', 'plus', 'friends', 'chat', 'top', 'hosting', 'settings']
const LEAVE_MS = 110
const ENTER_MS = 240
const STEP_MS = 24
const SHIFT = 26
/** Новый экран так и не пришёл (сеть, отмена) — старый возвращается на место. */
const GIVE_UP_MS = 4000

const met = new Set<ScreenId>()
let gone: HTMLElement | null = null
let cancelGiveUp: (() => void) | null = null
let dir = 1

export function leave(next: ScreenId, prev: ScreenId) {
  if (next === prev) return
  dropFocus()
  dir = ORDER.indexOf(next) >= ORDER.indexOf(prev) ? 1 : -1
  const old = activeScreen()
  if (!old) return
  cancelGiveUp?.()
  gone = old
  void glide(old, motionLevel() === 'full' ? { o: 0.25, x: -12 * dir } : { o: 0.25 }, { ms: LEAVE_MS, hold: true })
  cancelGiveUp = after(GIVE_UP_MS, () => {
    if (gone === old && old.isConnected) void glide(old, REST, { ms: LEAVE_MS })
    gone = null
  })
}

/**
 * Крупные куски экрана: сквозь обёртки с одним ребёнком. Размеров не спрашиваем: экран только что вставлен, и чтение
 * заставило бы считать всю вёрстку внутри той же задачи — на слабом ПК это лишние 30 мс в кадре перехода.
 */
function pieces(scr: HTMLElement): HTMLElement[] {
  let box: Element = scr
  for (let i = 0; i < 6; i++) {
    const kids = (Array.from(box.children) as HTMLElement[]).filter((x) => x instanceof HTMLElement && !x.hidden && !x.classList.contains('mo-shape'))
    if (kids.length !== 1) return kids.length ? kids.slice(0, 4) : [scr]
    if (!kids[0]!.children.length) return kids
    box = kids[0]!
  }
  return [scr]
}

/** Лобби собирается с краёв: плитки слева, док снизу, баннер справа; герой проявляется на месте. */
const EDGES: [string, { x?: number; y?: number }][] = [
  ['.lobby-left', { x: -28 }],
  ['.lobby-side', { y: 26 }],
  ['.lobby-who', { y: 18 }],
  ['.lobby-rec, .party-panel', { x: 28 }],
]

export function enter(screen: ScreenId) {
  cancelGiveUp?.()
  cancelGiveUp = null
  const old = gone
  gone = null
  const scr = activeScreen()
  // Лобби и «Сборки» остаются в документе скрытыми: поза ухода снимается, чтобы вернулись чистыми.
  if (old && old !== scr) settle(old)
  after(1000, forgetLostTiles)
  if (!scr) return
  settle(scr)
  const level = motionLevel()
  if (level === 'off') return void fadeIn(scr)
  if (screen === 'play') {
    void glide(scr, REST, { from: { o: 0.2 }, ms: 140 })
    if (level === 'full')
      for (const [sel, from] of EDGES) for (const el of scr.querySelectorAll<HTMLElement>(sel)) void glide(el, REST, { from: { ...from, o: 0 }, ms: ENTER_MS })
    return
  }
  // Ступенькой — только при первом заходе на экран за сеанс; дальше экран входит целиком.
  const first = !met.has(screen) && level === 'full'
  met.add(screen)
  const x = level === 'full' ? SHIFT * dir : 0
  pieces(scr).forEach((el, i) => void glide(el, REST, { from: { o: 0.12, x }, ms: ENTER_MS, delay: first ? Math.min(i, 2) * STEP_MS : 0 }))
}
