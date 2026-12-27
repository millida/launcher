import type { CaseOpenView, CaseView, Rarity } from '../../lib/rubies'

/**
 * Показ окна открытия без входа (только DEV): `?casedemo=1` на экране магазина.
 * Награды выдуманы здесь, ничего не списывается и в службу не ходит.
 */
const P = 'https://cdn.millida.net/cosmetics/previews/'
const it = (code: string, name: string, rarity: Rarity, file: string) => ({ code, name, slot: 'WINGS', rarity, preview: P + file })

/** `?casedemo=1` — три вещи подряд; `epic|legend|relic` — принудительный дроп этой редкости; `slow` — ответ через 6 с. */
const mode = () => new URLSearchParams(location.search).get('casedemo')
const FORCED: Record<string, () => CaseOpenView[]> = {
  epic: () => [
    { kind: 'item', top: true, rarity: 'EPIC', rewards: [{ kind: 'item', item: it('DEMONIC_OVERLORD_WINGS', 'Демонические крылья', 'EPIC', 'DEMONIC_OVERLORD_WINGS.cf6490bbd7.png'), dup: true, amount: 120 }, { kind: 'shards', amount: 120 }] },
  ],
  legend: () => [{ kind: 'item', top: true, rarity: 'LEGENDARY', rewards: [{ kind: 'item', item: it('MILLIDA_ANGELIC_WINGS', 'Ангельские крылья', 'LEGENDARY', 'MILLIDA_ANGELIC_WINGS.png') }, { kind: 'rubies', amount: 150 }] }],
  relic: () => [{ kind: 'item', top: true, rarity: 'RELIC', rewards: [{ kind: 'item', item: it('MILLIDA_GREAT_DRAGON_WINGS', 'Крылья великого дракона', 'RELIC', 'MILLIDA_GREAT_DRAGON_WINGS.png') }, { kind: 'shards', amount: 120 }] }],
}
export const demoDelay = () => (mode() === 'slow' ? 6000 : 400)
export const demoOpens = (): CaseOpenView[] => (FORCED[mode() ?? '']?.() ?? defaultOpens())
const defaultOpens = (): CaseOpenView[] => [
  { kind: 'item', top: false, rarity: 'RARE', rewards: [{ kind: 'item', item: it('HOLOGRAPHIC_WINGS', 'Голокрылья', 'RARE', 'HOLOGRAPHIC_WINGS.26679d4169.png') }] },
  { kind: 'item', top: true, rarity: 'EPIC', rewards: [{ kind: 'item', item: it('DEMONIC_OVERLORD_WINGS', 'Демонические крылья', 'EPIC', 'DEMONIC_OVERLORD_WINGS.cf6490bbd7.png') }] },
  { kind: 'item', top: true, rarity: 'LEGENDARY', rewards: [{ kind: 'item', item: it('MILLIDA_ANGELIC_WINGS', 'Ангельские крылья', 'LEGENDARY', 'MILLIDA_ANGELIC_WINGS.png') }, { kind: 'shards', amount: 60 }] },
]

export const demoCase: CaseView = {
  /** `&chest=wings` — каким сундуком открывать: у каждого свой ролик. */
  get id() {
    return new URLSearchParams(location.search).get('chest') || 'pets'
  },
  title: 'Крылья', price: 590, basePrice: 590, ofDay: false, color: 'ffc93d', odds: [], pityLeft: 4, pity: 10, pityFrom: 'EPIC',
  left: 9, total: 12, sets: [],
  cover: [
    it('MILLIDA_GREAT_DRAGON_WINGS', 'Крылья великого дракона', 'MYTHIC', 'MILLIDA_GREAT_DRAGON_WINGS.png'),
    it('MILLIDA_ANGELIC_WINGS', 'Ангельские крылья', 'LEGENDARY', 'MILLIDA_ANGELIC_WINGS.png'),
    it('DEMONIC_OVERLORD_WINGS', 'Демонические крылья', 'EPIC', 'DEMONIC_OVERLORD_WINGS.cf6490bbd7.png'),
    it('HOLOGRAPHIC_WINGS', 'Голокрылья', 'RARE', 'HOLOGRAPHIC_WINGS.26679d4169.png'),
  ],
}

export const demoRun = () => ['1', 'epic', 'legend', 'relic', 'slow'].includes(mode() ?? '')
