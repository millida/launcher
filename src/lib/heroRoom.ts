/*
 * Место героя в лобби: на нём не лежит ни одна кнопка, от шапки до подошв он виден целиком (владелец 25.12.2026).
 * Подошвы стоят над полкой «Играть» и кнопками на ней, рост — самый большой, при котором ни шапка, ни крылья не заходят на плитки
 * слева, баннер справа и верхние кнопки. Без three.js: тем же расчётом ставит заглушку стартовый код.
 */

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Подошвы над кнопками: носок в шаге опускается на несколько точек. */
export const FEET_GAP = 8
/** Воздух между героем и соседями: крылья в покое ходят на два десятка точек. */
export const HERO_GAP = 22
/** Мельче героя не делаем: дальше уже не разглядеть лица. */
export const HERO_MIN = 0.4

/** От низа окна до верха кнопок над полкой: плита 141, зазор 9, кнопка 40 (stage/lobby-dock.css), увеличенные вместе с окном. */
const DOCK_PX = 190
const DOCK_ZOOM: readonly [number, number][] = [
  [2400, 1.6],
  [1800, 1.3],
]
export const dockZoom = (windowW: number): number => DOCK_ZOOM.find(([w]) => windowW >= w)?.[1] ?? 1
/** В высоком окне ноги выше кнопок, на этой доле сцены: так герой стоит в выпущенной 2.27.0. */
const FEET_AT = 0.77

/** Хотбар прерванных первых шагов над кнопками: он сам 78 и зазор 8 (stage/lobby-stage.css). */
export const HOTBAR_PX = 86

/**
 * Линия подошв — доля высоты сцены. Высота полки берётся из правила, а не со страницы: посреди открытия экрана полка ещё едет.
 * `over` — что ещё стоит на кнопках над полкой.
 */
export function dockFeetAt(scene: number, windowW: number, zoom = 0, over = 0): number {
  return Math.min(FEET_AT, (scene - (DOCK_PX + over) * (zoom || dockZoom(windowW)) - FEET_GAP) / scene)
}

const meets = (p: Box, foot: { x: number; y: number }, k: number, wall: Box): boolean =>
  foot.x + (p.left - foot.x) * k < wall.right + HERO_GAP &&
  foot.x + (p.right - foot.x) * k > wall.left - HERO_GAP &&
  foot.y + (p.top - foot.y) * k < wall.bottom + HERO_GAP &&
  foot.y + (p.bottom - foot.y) * k > wall.top - HERO_GAP

const STEP = 0.02

/**
 * Во сколько раз герой меньше обычного роста, чтобы ни одной частью не зайти на соседей. `parts` — его части при обычном
 * росте, `foot` — точка между подошвами: рост меняется вокруг неё, и подошвы остаются на линии.
 */
export function heroScale(parts: readonly Box[], foot: { x: number; y: number }, walls: readonly Box[]): number {
  if (!parts.length || !walls.length) return 1
  // Сверху вниз: у маленького героя крылья опускаются, и он задел бы низкого соседа, над которым большой стоит свободно.
  for (let k = 1; k > HERO_MIN; k -= STEP) if (!walls.some((w) => parts.some((p) => meets(p, foot, k, w)))) return k
  return HERO_MIN
}

/** Соседи героя: плитки слева, баннер или пати справа, заметки, верхние кнопки, имя лаунчера. */
const WALLS = '.lobby-left, .lrec-wrap, .pty, .lobby-notes > *, .topbar.is-lobby, .tb-center'

/** Их прямоугольники от угла сцены `stage`. */
export function heroWalls(stage: HTMLElement): Box[] {
  const at = stage.getBoundingClientRect()
  const out: Box[] = []
  for (const el of document.querySelectorAll<HTMLElement>(WALLS)) {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) continue
    out.push({ left: r.left - at.left, top: r.top - at.top, right: r.right - at.left, bottom: r.bottom - at.top })
  }
  return out
}

/** Тень под подошвами стоит на той же линии, что и они (stage/lobby-around.css). */
export function putShadow(stage: HTMLElement, feet: number, tall: number): void {
  stage.style.setProperty('--foot-y', Math.round(feet) + 'px')
  stage.style.setProperty('--foot-w', Math.round(tall * 0.62) + 'px')
}

/** Рука чуть шире плеч: половина роста на всю ширину — тело без вещей. */
export function bodyBox(foot: { x: number; y: number }, tall: number): Box {
  return { left: foot.x - tall * 0.26, right: foot.x + tall * 0.26, top: foot.y - tall, bottom: foot.y }
}
