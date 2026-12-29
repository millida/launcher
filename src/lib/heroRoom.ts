/*
 * Место героя в лобби: подошвы стоят над полкой «Играть» и кнопками на ней. Рост у всех одинаковый и считается по самому телу:
 * шапка, крылья и питомец его не меняют, они уходят за плитки, баннер и верхние кнопки (владелец 25.12.2026, 20:12: «персонаж
 * слишком маленький»). Без three.js: тем же расчётом ставит заглушку стартовый код.
 */

/** Подошвы над кнопками: носок в шаге опускается на несколько точек. */
export const FEET_GAP = 8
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

/** Герой на пьедестале с номером выше обычного на эту долю роста: подножие встаёт туда, где стояли подошвы. */
export const PLINTH_LIFT = 6.7 / 32

/** Тень под подошвами стоит на той же линии, что и они (stage/lobby-around.css). */
export function putShadow(stage: HTMLElement, feet: number, tall: number): void {
  stage.style.setProperty('--foot-y', Math.round(feet) + 'px')
  stage.style.setProperty('--foot-w', Math.round(tall * 0.62) + 'px')
}
