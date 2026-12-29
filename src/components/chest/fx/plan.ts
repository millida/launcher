import type { CaseOpenView, CaseReward, Rarity } from '../../../lib/rubies'
import type { Theme } from '../../daily/chestThemes'
import { RARITY_ORDER, rarityRank } from '../../shop/rarity'

/**
 * Сценарий открытия по миллисекундам (23.12.2026). Чистые числа: сцену по ним играет scene.ts,
 * проверяет plan.test.ts. Чем реже вещь, тем больше толчков изнутри, дольше тишина и тяжелее стоп-кадр.
 */
export interface Plan {
  /** Сундук падает сверху и встаёт. */
  arrive: number
  /** Толчки изнутри: каждый поднимает цвет комнаты на ступень редкости. */
  knocks: { ms: number; rarity: Rarity }[]
  /** Свет гаснет перед ударом. */
  hush: number
  /** Сжатие: сундук приседает перед взрывом. */
  squash: number
  /** Стоп-кадр в самый момент удара. */
  stop: number
  /** Вещь вылетает с одним оборотом и встаёт лицом. */
  fly: number
  /** Вещь висит чёрным силуэтом, потом загорается по клеткам. */
  shade: number
  /** Тряска камеры на взрыве, единицы мира (1 = тексель сундука). */
  shake: number
  /** Кубиков из сундука. */
  cubes: number
  /** Замедление сразу после удара, мс настоящего времени: миг, когда всё в воздухе. */
  slow: number
  beam: boolean
  bolt: boolean
  /** Толчки — удары самого игрока: `ms` тогда — самый короткий промежуток до следующего. */
  hand: boolean
  /** Вещь выходит на героя: он ловит её и надевает. */
  worn: boolean
}

const ROWS: Record<Rarity, { knocks: number[]; hush: number; squash: number; stop: number; fly: number; shade: number; shake: number; cubes: number; slow: number }> = {
  COMMON: { knocks: [], hush: 0, squash: 190, stop: 40, fly: 420, shade: 0, shake: 0.4, cubes: 18, slow: 0 },
  UNCOMMON: { knocks: [], hush: 0, squash: 200, stop: 40, fly: 440, shade: 0, shake: 0.5, cubes: 24, slow: 0 },
  RARE: { knocks: [320], hush: 0, squash: 220, stop: 60, fly: 460, shade: 0, shake: 0.8, cubes: 40, slow: 0 },
  EPIC: { knocks: [380, 320], hush: 80, squash: 260, stop: 80, fly: 520, shade: 0, shake: 1.3, cubes: 70, slow: 120 },
  LEGENDARY: { knocks: [440, 380, 320], hush: 300, squash: 340, stop: 130, fly: 640, shade: 620, shake: 2, cubes: 110, slow: 200 },
  MYTHIC: { knocks: [420, 380, 340, 300], hush: 380, squash: 360, stop: 150, fly: 640, shade: 640, shake: 2.6, cubes: 130, slow: 240 },
  RELIC: { knocks: [420, 380, 350, 320, 290], hush: 460, squash: 420, stop: 170, fly: 720, shade: 820, shake: 2.6, cubes: 140, slow: 280 },
}

/** Сундуки, которые разбивает сам игрок. Остальные открываются сами, пока владелец не посмотрел первый. */
export const HAND: ReadonlySet<Theme> = new Set<Theme>(['mythic'])
/**
 * Ударов всегда три. Не открылся с третьего — внутри легендарная или выше: сундук повис на последней цепи и ждёт
 * четвёртого. `hush` — тишина, когда держать уже нечему, `squash` — падение, `slow` — время после взрыва.
 */
const HAND_ROWS: typeof ROWS = {
  COMMON: { knocks: [130, 130, 150], hush: 0, squash: 130, stop: 50, fly: 420, shade: 0, shake: 0.9, cubes: 26, slow: 0 },
  UNCOMMON: { knocks: [130, 130, 160], hush: 0, squash: 130, stop: 55, fly: 440, shade: 0, shake: 1.1, cubes: 34, slow: 0 },
  RARE: { knocks: [140, 140, 180], hush: 100, squash: 140, stop: 70, fly: 480, shade: 0, shake: 1.5, cubes: 48, slow: 140 },
  EPIC: { knocks: [150, 150, 210], hush: 240, squash: 140, stop: 95, fly: 560, shade: 260, shake: 2, cubes: 74, slow: 300 },
  LEGENDARY: { knocks: [160, 160, 460, 240], hush: 460, squash: 140, stop: 130, fly: 640, shade: 480, shake: 2.6, cubes: 104, slow: 480 },
  MYTHIC: { knocks: [170, 170, 520, 280], hush: 640, squash: 140, stop: 165, fly: 680, shade: 560, shake: 3.3, cubes: 130, slow: 660 },
  RELIC: { knocks: [170, 170, 560, 300], hush: 780, squash: 140, stop: 185, fly: 740, shade: 680, shake: 3.6, cubes: 140, slow: 780 },
}
/** Игрок не бьёт: через столько небо бьёт само. Первый удар ждём дольше — человек ещё смотрит. */
export const AUTO_MS = [1900, 900, 900, 1300]

/** Падение сундука. Повторное открытие в том же сеансе — короче. */
const ARRIVE = 360
/** У своего сундука ящика появление длиннее: это его выход. Обычная вещь всё равно укладывается в 1,5 с. */
const ARRIVE_BY: Record<Theme, number> = {
  flame: 520, dark: 560, mythic: 1120, future: 560, wings: 560, pets: 600, emotes: 560, starter: 580, capes: 520,
  hats: 540, effects: 540, shards: 560, newyear: 520, cozy: 520, banners: 560,
}
/** Скорость сцены в замедлении. */
export const SLOW_RATE = 0.35
/** Во столько раз короче ожидание со второго открытия подряд; удар и стоп-кадр не трогаем. */
export const REPEAT_K = 0.55
/** Повтор вещи до раскрытия обещает не больше редкой: она сейчас рассыплется. */
const DUP_CAP: Rarity = 'RARE'

export interface PlanOpts {
  /** Первая награда ящика: сундук падает. Следующие вылетают из уже стоящего. */
  first?: boolean
  repeat?: boolean
  theme?: Theme
  /** Не главная награда ящика: сундук отдаёт её с одного удара. */
  short?: boolean
  /** Случай 0…1: каким путём цвет поднимается к редкости. */
  luck?: number
}

/** Цвета толчков: последние ступени лестницы, последний — всегда сама редкость. */
export function knockColors(rarity: Rarity, n: number): Rarity[] {
  const at = RARITY_ORDER.indexOf(rarity)
  return Array.from({ length: n }, (_, i) => RARITY_ORDER[Math.max(1, at - (n - 1 - i))]!)
}

/**
 * Цвет удара игрока. До последнего он занижает: может стоять на месте, может прыгнуть через ступень на самом конце.
 * Выше самой вещи не светит никогда — сцена не обещает того, чего нет.
 */
export function hitColors(rarity: Rarity, n: number, luck = 0.5): Rarity[] {
  const at = RARITY_ORDER.indexOf(rarity)
  // Сколько ступеней остаётся на последний удар: чаще одна, изредка две.
  const jump = Math.min(at, n > 1 && luck > 0.72 ? 2 : 1)
  const before = at - jump
  const out: Rarity[] = []
  for (let i = 0; i < n - 1; i++) {
    const back = n - 2 - i
    const lag = luck < 0.4 ? Math.max(0, back - 1) : back
    out.push(RARITY_ORDER[Math.max(0, before - lag)]!)
  }
  return [...out, rarity]
}

/** Чем выглядит награда на сцене. */
export type Show = 'item' | 'dup' | 'fragment' | 'gem'
export const showOf = (r: CaseReward): Show => (!r.item ? 'gem' : r.kind === 'fragments' ? 'fragment' : r.dup ? 'dup' : 'item')

/** Какой редкостью играет сцена: валюта — обычная, фрагмент — не выше эпика, пока вещь не собрана. */
export function stageRarity(r: CaseReward): Rarity {
  if (!r.item) return 'COMMON'
  const show = showOf(r)
  if (show === 'dup') return capped(r.item.rarity, DUP_CAP)
  if (show === 'fragment') return capped(r.item.rarity, r.frag?.done ? 'EPIC' : 'UNCOMMON')
  return r.item.rarity
}
const capped = (r: Rarity, max: Rarity): Rarity => (rarityRank(r) > rarityRank(max) ? max : r)

export function planOf(r: CaseReward, opts: PlanOpts = {}): Plan {
  const rarity = stageRarity(r)
  const hand = !!opts.theme && HAND.has(opts.theme)
  const row = (hand ? HAND_ROWS : ROWS)[rarity]
  const k = opts.repeat ? REPEAT_K : 1
  const ms = (n: number) => Math.round(n * k)
  const steps = hand && opts.short ? row.knocks.slice(-1) : row.knocks
  const colors = hand ? hitColors(rarity, steps.length, opts.luck) : knockColors(rarity, steps.length)
  return {
    arrive: opts.first ? ms(opts.theme ? ARRIVE_BY[opts.theme] : ARRIVE) : 0,
    knocks: steps.map((n, i) => ({ ms: ms(n), rarity: colors[i]! })),
    hush: ms(row.hush),
    squash: ms(row.squash),
    stop: row.stop,
    fly: row.fly,
    shade: ms(row.shade),
    shake: row.shake,
    cubes: row.cubes,
    slow: ms(row.slow),
    beam: rarityRank(rarity) >= rarityRank('LEGENDARY'),
    bolt: !hand && rarity === 'MYTHIC',
    hand,
    worn: hand && !opts.short && showOf(r) === 'item' && rarityRank(rarity) >= rarityRank('MYTHIC'),
  }
}

/** Две вспышки молнии мифики перед ударом. */
export const BOLT_MS = 190
/** Стоп-кадр на приземлении каждого толчка. */
export const KNOCK_STOP_MS = 30

/** От нажатия до вещи в полном цвете, если ответ службы уже есть. */
export const msToItem = (p: Plan): number => p.arrive + p.knocks.reduce((a, k) => a + k.ms + KNOCK_STOP_MS, 0) + p.hush + (p.bolt ? BOLT_MS : 0) + p.squash + p.stop + Math.round(p.slow * (1 - SLOW_RATE)) + p.fly + p.shade

/** Фрагменты летят по одному; больше восьми — крупнее шаг, а не дольше сцена. */
export const FRAG_STEP_MS = 95
export const fragPieces = (gain: number): number => Math.max(1, Math.min(8, Math.round(gain)))

/** Камней в фонтане: растёт медленнее суммы. */
export const gemCount = (amount: number): number => Math.max(6, Math.min(26, Math.round(4 + Math.sqrt(Math.max(0, amount)) * 1.3)))

/** Одна награда на показе: своя и её место в ответе службы (по нему вызывающий рисует «Докупить»). */
export interface Shown {
  r: CaseReward
  at: number
  /** Осколки за повтор — приходят той же сценой, а не отдельной карточкой. */
  back?: number
}

/** Порядок показа: валюта, фрагменты, вещи от обычной к редкой. Осколки за повтор прикреплены к самому повтору. */
export function showOrder(list: CaseReward[]): Shown[] {
  const out: Shown[] = []
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!
    if (!r.dup || !r.item) {
      out.push({ r, at: i })
      continue
    }
    const after = list[i + 1]
    const pays = after?.kind === 'shards' && !after.item && (!r.amount || r.amount === after.amount)
    out.push({ r, at: i, back: r.amount || (pays ? after!.amount ?? 0 : 0) })
    if (pays) i++
  }
  const weight = (r: CaseReward) => (!r.item ? 0 : r.kind === 'fragments' ? 1 : r.dup ? 2 : 3 + rarityRank(r.item.rarity))
  return out.map((s, i) => ({ s, i })).sort((a, b) => weight(a.s.r) - weight(b.s.r) || a.i - b.i).map((x) => x.s)
}

/** Пачка ящиков (×10) играет свою сцену: блоки в сетке, лучший последним. */
export const isBatch = (opens: CaseOpenView[]): boolean => opens.length > 5

const rankOf = (r: CaseReward) => (r.item ? rarityRank(r.item.rarity) : -1)
export const bestOf = (list: Shown[]): CaseReward => list.reduce((b, s) => (rankOf(s.r) > rankOf(b) ? s.r : b), list[0]!.r)

/** ×10: главная награда каждого ящика — в клетку, лучшая из всех — последней; осколки за повтор остаются при нём. */
export function batchOf(opens: CaseOpenView[]): Shown[] {
  const cells = opens.flatMap((o) => showOrder(o.rewards).slice(-1))
  if (!cells.length) return cells
  const best = bestOf(cells)
  return [...cells.filter((s) => s.r !== best), ...cells.filter((s) => s.r === best)]
}

/** Место награды на итоге, единицы мира. */
export interface Place {
  /** Номер награды в порядке показа. */
  i: number
  x: number
  size: number
  /** Ширина под подпись. */
  w: number
  main: boolean
}

/** Во всю ширину обычного окна; больше наград — всё мельче разом. */
const ROW_W = 74
/**
 * Итог слева направо: лучшая вещь в середине и вдвое крупнее, остальное по бокам на той же полке.
 * Валюта — с краю и одного размера: рубины и осколки держат главную вещь, а не спорят с ней.
 */
export function rowOf(list: Shown[]): Place[] {
  const all = list.map((s, i) => ({ i, gem: !s.r.item, dup: showOf(s.r) === 'dup' }))
  const top = all[all.length - 1]
  const main = top && !top.gem ? top : undefined
  const rest = all.filter((x) => x !== main)
  // Без главной вещи валюта встаёт крупнее и в прежнем порядке.
  const big = main ? 1 : 1.3
  const sides = main ? [...rest.filter((x) => !x.gem).reverse(), ...rest.filter((x) => x.gem)] : rest
  const cut = Math.floor(sides.length / 2)
  const order = main ? [...sides.slice(0, cut).reverse(), main, ...sides.slice(cut)] : sides
  const wide = order.map((x) => (x === main ? (x.dup ? 26 : 38) : (x.gem ? 17 : 20) * big))
  const total = wide.reduce((a, b) => a + b, 0)
  const k = Math.min(1, ROW_W / Math.max(1, total))
  let at = (-total * k) / 2
  return order.map((x, n) => {
    const w = wide[n]! * k
    at += w
    return { i: x.i, x: at - w / 2, size: (x === main ? (x.dup ? 17 : 26) : (x.gem ? 10.8 : 13) * big) * k, w, main: x === main }
  })
}

/** Когда лопается каждый блок ×10, мс от начала раскрытия: обычные быстро, эпик ждёт, лучший — после паузы. */
export function batchBeats(rarities: (Rarity | undefined)[], repeat = false): number[] {
  const k = repeat ? REPEAT_K : 1
  let at = 0
  return rarities.map((r, i) => {
    const last = i === rarities.length - 1
    at += Math.round((last ? 700 : rarityRank(r) >= rarityRank('EPIC') ? 380 : 150) * k)
    return at
  })
}
