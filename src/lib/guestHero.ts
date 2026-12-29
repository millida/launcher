import { getAccount } from '../state/accounts'
import type { LookSkin } from './lobbySkin'

/**
 * Герой вместо гостя: 19 скинов, которые выбрал владелец (25.12.2026). Гость видит героя, вошедший — себя. Файлы лежат в сборке
 * (public/skins/heroes, 40 КБ на всех): гость часто без сети, и ждать первого кадра ему нечего.
 * Порядок — по запускам: первой 010, дальше девушка и парень по очереди, соседи не похожи. Буква — руки: s тонкие, c обычные.
 */
const HEROES = ['010s', '411s', '127s', '017c', '102s', '408c', '269s', '443c', '138s', '487s', '419c', '499s', '406s', '420c', '475s', '466c', '001c', '542c', '415c'] as const

const RUN_KEY = 'm-guest-run'

const heroOf = (code: string): LookSkin => ({ skin: '/skins/heroes/' + code.slice(0, 3) + '.png', slim: code[3] === 's', cape: null })

/** Окно «Твой скин»: десять из тех же девятнадцати, соседи не похожи. Снимки — public/skins/pick. */
export const PICK_HEROES = (['010s', '411s', '443c', '415c', '127s', '499s', '269s', '542c', '138s', '466c'] as const).map((code) => ({ code: code.slice(0, 3), look: heroOf(code) }))

export const heroAt = (run: number): LookSkin => heroOf(HEROES[((run % HEROES.length) + HEROES.length) % HEROES.length]!)

/** Вошёл, а своего скина нет: белый человечек и рядом «Поставить скин» (владелец 29.12.2026). */
export const BARE_LOOK: LookSkin = { skin: '/skins/white.png', slim: false, cape: null }

/** Главная героиня: запасной скин, когда свой есть, но не приехал. */
export const MAIN_HERO: LookSkin = heroAt(0)

let run: number | null = null
/** Номер запуска: один на всё время, пока окно открыто, — в лобби, магазине и сундуке стоит один и тот же герой. */
function runNow(): number {
  if (run !== null) return run
  run = 0
  try {
    run = Number(localStorage.getItem(RUN_KEY)) || 0
    localStorage.setItem(RUN_KEY, String(run + 1))
  } catch {}
  return run
}

export const guestHero = (): LookSkin => heroAt(runNow())

/** Второй в парной эмоции: следующий по списку, рядом с собой он не встанет. */
export const partnerHero = (): LookSkin => heroAt(runNow() + 1)

/** Герой, если смотрит гость: не вошёл в Millida и не играет по лицензии. null — у человека есть свой скин. */
export function guestLook(signedIn: boolean): LookSkin | null {
  if (signedIn) return null
  const a = getAccount()
  return !a || a.kind === 'offline' ? guestHero() : null
}

/** У каждого сундука свой герой, тот же, что на сайте (таблица чата моделей, 25.12.2026). Ключ — имя ролика. */
const CHEST: Record<string, (typeof HEROES)[number]> = {
  wings: '010s', wither: '017c', portal: '487s', end: '411s', newyear: '138s', effects: '127s',
  capes: '443c', emotes: '466c', hats: '269s', pets: '102s', shards: '406s', starter: '542c',
}

/** Герой гостя в ролике: `film` — имя с отпечатком (`wings.8d29377a97`). */
export const chestHero = (film: string): LookSkin | null => {
  const code = CHEST[film.split('.')[0]!]
  return code ? heroOf(code) : null
}
