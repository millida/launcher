// Лёгкая часть снимков набора: размеры кадра, кадр по месту вещи, пропорции. Отдельно от
// outfitSnapshot.ts, который тянет three.js: экраны магазина берут отсюда числа и не грузят 3D.

/**
 * Размер кадра — ровно как показ в карточке (3:4, CSS-пиксели): движок сам
 * рендерит с запасом плотности экрана, и картинка не пережимается браузером.
 */
export const SHOT_W = 240
export const SHOT_H = 320

/**
 * Высота кадра ленты — по плитке, на которой она играет, а не одна на всех. Лента из 24 кадров по 480 px —
 * 22 МБ раскрытой картинки, а стоит в ряду высотой 48–190 px (24.12.2026: пять таких лент держали 100 МБ на
 * экране PLUS). Ступени общие, чтобы соседние плитки делили одну ленту.
 */
export const LOOP_HEIGHTS = [96, 128, 192, 256, 384, 480] as const
export function loopHeight(el: Element | null | undefined, ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1): number {
  const need = (el?.clientHeight ?? 0) * ratio
  const top = LOOP_HEIGHTS[LOOP_HEIGHTS.length - 1]!
  // Две-три сотых растяжения глаз не видит, а ступень экономит вдвое.
  return need > 0 ? (LOOP_HEIGHTS.find((h) => h >= need * 0.97) ?? top) : top
}

export type ShotFocus = 'full' | 'body' | 'head' | 'upper' | 'legs' | 'back' | 'wide' | 'winged' | 'brim' | 'hero'

/** Герой страницы игрока: снимается с запасом по краям, чтобы крылья и меч не резались; лишнее поле убирает карточка (useSnug). */
export const HERO_H = 720
export const HERO_ASPECT = 1.3
/** Линия ног на снимке образа, доля высоты. */
export const SHOT_FEET = 0.94
export const HERO_FILL = 0.52
export const HERO_FEET = 0.95
/** Лицом к зрителю: видно и крылья, и меч за спиной. */
export const HERO_YAW = -0.2

const SLOT_FOCUS: Record<string, ShotFocus> = {
  HAT: 'head', HEAD: 'head', FACE: 'head', EARS: 'head',
  BACK: 'back', CAPE: 'back',
  // Крылья шире плеч: крупный план со спины резал их рамкой плитки, поэтому кадр шире и со спины.
  WINGS: 'wide',
  SHOES: 'legs', FEET: 'legs', PANTS: 'legs', SKIRT: 'legs',
  PET: 'full',
  // Частицы эффекта и ауры идут вокруг всей фигуры: крупный план тела резал их краем плитки (13.11.2026).
  EFFECT: 'full', AURA: 'full',
  ARMS: 'upper', HAND: 'upper', SHOULDERS: 'upper', SHOULDER: 'upper', ACCESSORY: 'upper',
}
export const focusOf = (slot: string): ShotFocus => SLOT_FOCUS[slot] ?? 'body'

/**
 * Пропорции кадра (ширина/высота) — те же, что у плитки: иначе браузер
 * растягивал снимок 3:4 в квадрат, и персонаж с крыльями выходил сплюснутым.
 * Округляем до 0,05, чтобы соседние плитки делили кэш.
 */
export const shotAspect = (w: number, h: number) => (w > 0 && h > 0 ? Math.max(0.4, Math.min(2.5, Math.round((w / h) * 20) / 20)) : SHOT_W / SHOT_H)
