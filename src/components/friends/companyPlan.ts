import type { Spot } from './companyScene'

/** Рядом с игроком — до четырёх друзей в сети. */
export const COMPANY_MAX = 4
export type CompanyView = 'row' | 'doors'
/** Слева направо: второй друг, первый, сам игрок, третий, четвёртый — ближе всех тот, к кому можно зайти. */
const SEATS = [1, 0, -1, 2, 3] as const

/** Место: кто на нём (`me`, `f0`…, `x0`… — свободное), его колонка и фигура. */
export interface Seat extends Spot {
  key: string
  who: 'me' | 'free' | number
  /** Колонка подписи и нажатия, точки страницы. */
  left: number
  width: number
  on: boolean
  hidden: boolean
}

const TURN = 0.45
/** Над головой стоят ник и место. */
const NAME_H = 54

/** Во сколько раз человек с вещами выше самого себя: по нему фигура мельче, чтобы корона и питомец не лезли на имя. */
export type TopOf = (who: 'me' | number) => number

/** А: все на одной сцене. Выбранный выходит вперёд, справа от него — его имя и кнопки. */
function row(w: number, h: number, count: number, sel: number, topOf: TopOf): Seat[] {
  const feet = h - 14
  const base = [0.12, 0.305, 0.5, 0.695, 0.88]
  const tall = Math.min(h * 0.62, w * 0.24)
  let aside = 0
  return SEATS.map((n, i) => {
    const me = n < 0
    const who = me ? 'me' : n < count ? n : 'free'
    const on = sel >= 0 && n === sel
    let x = base[i]!
    let size = me ? tall * 1.2 : tall
    let back = false
    if (sel >= 0 && !on) {
      if (me) x = 0.235
      else if (who !== 'free') {
        // Остальные отходят к краям; третьему места у края нет — он встаёт позади.
        const at = aside++
        x = [0.075, 0.935, 0.345][at]!
        back = at === 2
        size = back ? tall * 0.72 : tall * 0.92
      }
    }
    if (on) (x = 0.45), (size = tall * 1.42)
    // У выбранного имя сбоку, остальным оставляем место сверху.
    if (who !== 'free') size = Math.min(size, (feet + (on ? 40 : -NAME_H)) / topOf(who))
    const width = w * (me ? 0.2 : 0.185)
    return { key: me ? 'me' : who === 'free' ? 'x' + i : 'f' + n, who, x: x * w, feet: back ? feet - 18 : feet, tall: size, yaw: on ? 0.24 : me ? (sel >= 0 ? TURN : 0.2) : x < 0.5 ? TURN : -TURN, dim: sel < 0 || on ? 1 : 0.5, back, left: x * w - width / 2, width, on, hidden: sel >= 0 && who === 'free' }
  })
}

/** Б: у каждого своё окно. Выбранное раздвигается. */
function doors(w: number, h: number, count: number, sel: number, topOf: TopOf): Seat[] {
  const gap = 10
  const grow = SEATS.map((n) => (n < 0 ? 1.25 : sel >= 0 && n === sel ? 2.9 : 1))
  const unit = (w - gap * (SEATS.length - 1)) / grow.reduce((a, b) => a + b, 0)
  let left = 0
  return SEATS.map((n, i) => {
    const me = n < 0
    const who = me ? 'me' : n < count ? n : 'free'
    const on = sel >= 0 && n === sel
    const width = unit * grow[i]!
    const seat: Seat = { key: me ? 'me' : who === 'free' ? 'x' + i : 'f' + n, who, x: on ? left + Math.min(width * 0.3, 130) : left + width / 2, feet: h - 98, tall: Math.min((h - 98) * 0.78, w * 0.24, (h - 98 - 8) / (who === 'free' ? 1 : topOf(who))), yaw: me ? 0.2 : x(i), dim: 1, left, width, on, hidden: false }
    left += width + gap
    return seat
  })
}
const x = (i: number) => (i < 2 ? TURN : -TURN)

export const planCompany = (view: CompanyView, w: number, h: number, count: number, sel: number, topOf: TopOf = () => 1): Seat[] => (view === 'doors' ? doors : row)(w, h, Math.min(count, COMPANY_MAX), sel, topOf)
