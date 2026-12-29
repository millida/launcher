/**
 * Кадр фигуры в магазине, «Моих вещах» и окне вещи (владелец 26.12.2026: «слишком маленький персонаж»): герой почти во всю
 * сцену, ноги у нижнего края. Рост считается по телу; крылья, шляпа или мешок не входят — фигура мельче, но не ниже SHOP_LEAST.
 * Вещь выше сцены и тогда (жирафья шея, торт) — фигура съезжает вниз, пока вещь не видна целиком.
 */
/** Рост фигуры, доля высоты сцены. */
export const SHOP_FILL = 0.85
export const SHOP_LEAST = 0.7
/** Линия ног, доля высоты сцены сверху. */
/** Ответ сцены вместо числа надетых вещей: контекста WebGL нет, фигуру рисует кто-то другой. */
export const NO_GL = -1

export const SHOP_FEET = 0.95
/** Параметры кадра для движка: центр фигуры в долях полукадра от середины. */
export const shopFit = (fill: number) => ({ fillY: fill, maxFillX: 1, offsetY: 1 - 2 * SHOP_FEET + fill }) as const
export const SHOP_FIT = shopFit(SHOP_FILL)
/** Экран PLUS: сцена узкая, а шляпа подписки широкая — фигура мельче, чтобы вокруг неё оставался воздух. */
export const PLUS_FILL = 0.45
/** Страница игрока: герой целиком внутри карточки, вместе с крыльями и шляпой. Чем больше вещь, тем мельче фигура. */
export const PORTRAIT_FEET = 0.95
export const PORTRAIT_FILL = 0.84
const PORTRAIT_EDGE = 0.97
/** Фигура машет и наклоняется: у высокой вещи остаётся запас до края. */
export const WHOLE_EDGE = 0.9
/** `lift` — фигура стоит на пьедестале: на сколько своего роста подошвы выше пола. */
export const portraitFit = (fillY: number, lift = 0) => ({ fillY, maxFillX: 1, offsetY: 1 - 2 * PORTRAIT_FEET + fillY * (1 + 2 * lift) }) as const
/** Рост фигуры, при котором образ помещается: box — образ в координатах кадра (-1…1), снятый при росте `fill`. */
export function portraitFill(box: { minX: number; maxX: number; maxY: number }, fill: number, tallest = PORTRAIT_FILL, edge = PORTRAIT_EDGE): number {
  const feet = 1 - 2 * PORTRAIT_FEET
  const side = Math.max(Math.abs(box.minX), Math.abs(box.maxX), 0.01)
  const up = Math.max(box.maxY - feet, 0.01)
  return Math.min(tallest, (fill * edge) / side, (fill * (edge - feet)) / up)
}
/** Рост в магазине: образ помещается целиком, но тело не мельче SHOP_LEAST (на экране PLUS — своего меньшего роста). */
export const shopFill = (box: { minX: number; maxX: number; maxY: number }, fill: number, tallest = SHOP_FILL, least = SHOP_LEAST): number =>
  Math.max(Math.min(tallest, least), portraitFill(box, fill, tallest))
/** Зазор между верхом вещи и краем сцены, px. */
const TOP_GAP = 8
/** Ниже фигуру не опускаем: ноги должны оставаться на сцене. */
const DROP_MAX = 0.05
/** На сколько px опустить фигуру: maxY — верх фигуры с вещами в координатах кадра (1 — верхний край), height — высота сцены. */
export const shopDrop = (maxY: number, height: number): number => Math.round(Math.min(height * DROP_MAX, Math.max(0, TOP_GAP - ((1 - maxY) / 2) * height)))
