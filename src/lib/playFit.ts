/**
 * Сколько ширины просит надпись кнопки «Играть», в долях размера шрифта. По ней CSS сам уменьшает буквы (pixel/lobby.css, --play-ems):
 * «Останавливаем…» торчала за края кнопки (25.12.2026). Без замера в браузере: длину видно в тесте на всех языках.
 * Доли взяты с запасом для самого жирного начертания.
 */
const NARROW = /[\s.,:;!'’|il1IjтгГ()ıі…-]/u
const WIDE = /[MWmw@ШЩЖЮФМшщжюфмыЫЉЊ—]/u
/** Иероглифы, кана, хангыль — квадрат. */
const SQUARE = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/u
/** Знаки над и под буквой ширины не занимают. */
const MARK = /\p{M}/u

export function emsOf(text: string): number {
  let n = 0
  for (const c of text) {
    if (MARK.test(c)) continue
    n += SQUARE.test(c) ? 1.02 : WIDE.test(c) ? 0.98 : NARROW.test(c) ? 0.46 : /\p{Lu}/u.test(c) ? 0.78 : 0.68
  }
  return Math.round(n * 100) / 100
}

/** Длинная фраза встаёт в две строки: считаем половину с запасом на неровный перенос, но не меньше самого длинного слова. */
export const twoLineEms = (text: string): number => Math.max((emsOf(text) / 2) * 1.2, ...text.split(/\s+/).map(emsOf))

/** Кнопка в точках: широкое и узкое окно; отступы, значок и зазор — всё, что занято не буквами. */
export const PLAY_W = { wide: 290, narrow: 230 }
export const PLAY_TAKEN = 78
/** Каким выйдет шрифт — то же правило, что в CSS. */
export const playPx = (ems: number, width: number, base: number): number => Math.min(base, (width - PLAY_TAKEN) / Math.max(1, ems))
