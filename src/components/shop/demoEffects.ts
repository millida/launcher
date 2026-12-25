/**
 * Демо витрины эффектов (только DEV, `?preview=user`): копия каталога службы
 * millida-services apps/trade-api/src/launcher/effects/effects.config.ts (origin/main, 01.12.2026)
 * и логики buildShelves — редкости и цены те же, что отдаёт прод. Как у команды (staff):
 * видны и виды, которые мод ещё не рисует (серия, след меча). `?fxplus=1` — игрок с PLUS.
 */

type Kind = 'kill_effect' | 'streak_banner' | 'swing_trail' | 'aura'
type Rarity = 'COMMON' | 'UNCOMMON' | 'RARE' | 'EPIC' | 'LEGENDARY'

const PRICE: Record<Rarity, number> = { COMMON: 150, UNCOMMON: 350, RARE: 700, EPIC: 1400, LEGENDARY: 4200 }
const KINDS: Kind[] = ['kill_effect', 'streak_banner', 'swing_trail', 'aura']
const TITLE: Record<Kind, string> = { kill_effect: 'Убийство', streak_banner: 'Серия', swing_trail: 'След меча', aura: 'Аура' }
const IN_PLUS: Record<Kind, boolean> = { kill_effect: true, aura: true, streak_banner: false, swing_trail: false }
const TAG: Record<Kind, string> = { kill_effect: 'KILL', streak_banner: 'STREAK', swing_trail: 'TRAIL', aura: 'AURA' }

const d = /*@__NO_SIDE_EFFECTS__*/ (kind: Kind, style: string, name: string, rarity: Rarity) => ({ kind, style, name, rarity })

const EFFECTS = [
  d('kill_effect', 'lightning', 'Молния', 'COMMON'),
  d('kill_effect', 'burst', 'Звёздный взрыв', 'COMMON'),
  d('kill_effect', 'confetti', 'Конфетти', 'COMMON'),
  d('kill_effect', 'shards', 'Осколки', 'COMMON'),
  d('kill_effect', 'pillar', 'Световой столб', 'COMMON'),
  d('kill_effect', 'ringFlash', 'Вспышка-кольцо', 'COMMON'),
  d('kill_effect', 'frag', 'Фраг', 'UNCOMMON'),
  d('kill_effect', 'glitch', 'Глитч', 'UNCOMMON'),
  d('kill_effect', 'soul', 'Душа', 'UNCOMMON'),
  d('kill_effect', 'snap', 'Щелчок', 'RARE'),
  d('kill_effect', 'blood', 'Кровавый всплеск', 'RARE'),
  d('kill_effect', 'pixels', 'Распад на пиксели', 'RARE'),
  d('kill_effect', 'tombstone', 'Надгробие', 'EPIC'),
  d('kill_effect', 'storm', 'Портал и смерч', 'EPIC'),
  d('kill_effect', 'ragdoll', 'Рэгдолл', 'EPIC'),
  d('kill_effect', 'angel', 'Ангел', 'LEGENDARY'),
  d('kill_effect', 'waves', 'Волны', 'COMMON'),
  d('kill_effect', 'salute', 'Салют', 'UNCOMMON'),
  d('kill_effect', 'flame', 'Погребальный огонь', 'UNCOMMON'),
  d('kill_effect', 'combo', 'Комбо', 'UNCOMMON'),
  d('kill_effect', 'freeze', 'Заморозка', 'RARE'),
  d('kill_effect', 'galaxy', 'Галактика', 'EPIC'),
  d('kill_effect', 'dragon', 'Дракон', 'LEGENDARY'),
  d('kill_effect', 'warden', 'Страж глубин', 'LEGENDARY'),
  d('kill_effect', 'skulls', 'Три черепа', 'LEGENDARY'),
  d('kill_effect', 'hammer', 'Громовой молот', 'EPIC'),
  d('kill_effect', 'knight', 'Тёмный рыцарь', 'EPIC'),
  d('kill_effect', 'endPortal', 'Портал в Край', 'EPIC'),
  d('kill_effect', 'ascend', 'Вознесение', 'EPIC'),
  d('kill_effect', 'mimic', 'Сундук-мимик', 'EPIC'),
  d('kill_effect', 'toll', 'Колокол судьбы', 'RARE'),
  d('kill_effect', 'ko', 'Нокаут', 'RARE'),
  d('kill_effect', 'anvil', 'Наковальня', 'RARE'),
  d('aura', 'spiral', 'Спираль', 'COMMON'),
  d('aura', 'rings', 'Кольца', 'COMMON'),
  d('aura', 'orbit', 'Орбиты', 'UNCOMMON'),
  d('aura', 'hearts', 'Сердца', 'UNCOMMON'),
  d('aura', 'star', 'Звезда', 'UNCOMMON'),
  d('aura', 'tornado', 'Вихрь', 'RARE'),
  d('aura', 'halo', 'Нимб', 'RARE'),
  d('aura', 'hat', 'Шляпа', 'RARE'),
  d('aura', 'tentacles', 'Щупальца', 'EPIC'),
  d('aura', 'wings', 'Крылья', 'EPIC'),
  d('aura', 'ghostHat', 'Призрачная шляпа', 'LEGENDARY'),
  d('streak_banner', 'pixel', 'Пиксельный', 'UNCOMMON'),
  d('streak_banner', 'flame', 'Пламя', 'RARE'),
  d('streak_banner', 'gold', 'Золото', 'EPIC'),
  d('streak_banner', 'legend', 'Легенда', 'LEGENDARY'),
  d('swing_trail', 'fire', 'Огонь', 'UNCOMMON'),
  d('swing_trail', 'ice', 'Лёд', 'UNCOMMON'),
  d('swing_trail', 'toxic', 'Яд', 'RARE'),
  d('swing_trail', 'void', 'Бездна', 'EPIC'),
  d('swing_trail', 'rainbow', 'Радуга', 'LEGENDARY'),
]

const codeOf = (kind: Kind, style: string) => 'FX_' + TAG[kind] + '_' + style.toUpperCase()

/** Сцены мода 0.3.43: служба подписывает их версией игры, а «Громовой молот» — свой у купивших «Молнию». */
const SCENES = ['dragon', 'warden', 'skulls', 'hammer', 'knight', 'endPortal', 'ascend', 'mimic', 'toll', 'ko', 'anvil']
const notes = (style: string) => (SCENES.includes(style) ? { note: 'С 1.15.2. Старее — распад на пиксели', ...(style === 'hammer' ? { ownedNote: 'Есть — вместо «Молнии»' } : {}) } : {})

const owned = /*@__PURE__*/ new Set<string>(['FX_KILL_HAMMER'])
const worn = /*@__PURE__*/ new Map<Kind, string>()
const plusOn = () => typeof location !== 'undefined' && new URLSearchParams(location.search).get('fxplus') === '1'

export function demoEffectShelves() {
  const plus = plusOn()
  return {
    shelves: KINDS.map((kind) => ({
      kind,
      title: TITLE[kind],
      equipped: worn.get(kind) ?? null,
      items: EFFECTS.filter((e) => e.kind === kind).map((e) => {
        const code = codeOf(kind, e.style)
        const bought = owned.has(code)
        const viaPlus = !bought && plus && IN_PLUS[kind]
        return { code, style: e.style, name: e.name, rarity: e.rarity, price: PRICE[e.rarity], plus: IN_PLUS[kind], owned: bought || viaPlus, viaPlus, equipped: worn.get(kind) === code, ...(kind === 'kill_effect' ? notes(e.style) : {}) }
      }),
    })),
  }
}

export function demoEffectBuy(body: { code?: string }, wallet: { balance: number }) {
  const def = EFFECTS.find((e) => codeOf(e.kind, e.style) === body.code)
  if (!def) throw new Error('Такого эффекта нет')
  const price = PRICE[def.rarity]
  if (wallet.balance < price) throw new Error('Не хватает рубинов')
  wallet.balance -= price
  owned.add(body.code!)
  return { balance: wallet.balance, code: body.code }
}

export function demoEffectEquip(body: { kind?: Kind; code?: string | null }) {
  if (!body.kind) throw new Error('Неизвестный тип эффекта')
  if (!body.code) worn.delete(body.kind)
  else worn.set(body.kind, body.code)
  return { ok: true, equipped: body.code ?? null }
}
