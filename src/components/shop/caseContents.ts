import { loadCaseContents, loadRules, type CaseContents, type ChestTier, type ItemRef, type Rarity, type Rules } from '../../lib/rubies'
import { CHEST_CONFIG } from '../daily/chestDrops'
import type { Coin } from './CaseShowcase'
import { loadCosmeticCatalog, loadCosmeticOwned, type CosmeticItem } from '../../lib/gameProfile'

/** Состав ящика: один запрос на ящик за сеанс, неудача не запоминается. */
type Contents = CaseContents & { coins?: Coin[] }
const asked = new Map<string, Promise<Contents>>()
const known = new Map<string, Contents>()

function once(id: string, load: () => Promise<Contents>): Promise<Contents> {
  const hit = asked.get(id)
  if (hit) return hit
  const p = load()
  asked.set(id, p)
  p.then(
    (c) => known.set(id, c),
    () => asked.delete(id),
  )
  return p
}

export const caseContents = (id: string): Promise<Contents> => once(id, () => loadCaseContents(id))
/** Уже пришедший состав: окно с ним стоит с первого кадра. */
export const contentsNow = (id: string): Contents | null => known.get(id) ?? null

const playId = (theme?: string, tier: ChestTier = 'COMMON') => 'play:' + tier + ':' + (theme ?? '')
const inShop = (it: CosmeticItem) => (it.channel ?? 'SHOP').toUpperCase() === 'SHOP' && !it.staffOnly
const refOf = (it: CosmeticItem): ItemRef => ({
  code: it.id,
  name: it.name,
  slot: it.slot,
  rarity: (it.rarity as Rarity | undefined) ?? 'COMMON',
  preview: it.preview ?? null,
  color: it.tint,
  tintFrom: it.tintFrom,
})

/** Осколки и рубины сундука этого уровня: числа службы (`/rubies/rules`), они меняются без выпуска лаунчера. Старая служба не шлёт — таблица сборки. */
export function chestCoins(rules?: Pick<Rules, 'chests'> | null, tier: ChestTier = 'COMMON'): Coin[] {
  const def = rules?.chests?.items?.find((c) => c.tier === tier)
  const [min, max] = CHEST_CONFIG.drops[tier].shards
  const coins: Coin[] = [{ kind: 'shards', ...(def?.shards ?? { min, max }), always: true }]
  if (def?.rubies && def.rubies.max > 0) coins.push({ kind: 'rubies', min: def.rubies.min, max: def.rubies.max, always: (def.rubies.pct ?? 0) >= 100 })
  return coins
}

/**
 * Состав сундука за игру, пропуска и подарка: вещи у всех уровней одни, больше только осколков. Своей ручки у службы нет, правило то же, что у неё: все вещи магазина,
 * зимой — только с меткой `winter`; таких нет — снова все.
 */
export const playContents = (theme?: string, tier?: ChestTier): Promise<Contents> =>
  once(playId(theme, tier), async () => {
    const [cat, own, rules] = await Promise.all([loadCosmeticCatalog(), loadCosmeticOwned().catch(() => ({ items: [] as string[] })), loadRules().catch(() => null)])
    const all = cat.items.filter(inShop)
    const winter = theme === 'newyear' ? all.filter((it) => it.tags?.includes('winter')) : []
    const mine = new Set(own.items)
    return { id: playId(theme, tier), coins: chestCoins(rules, tier), items: (winter.length ? winter : all).map((it) => ({ item: refOf(it), owned: mine.has(it.id), chance: 0 })) }
  })
export const playContentsNow = (theme?: string, tier?: ChestTier) => contentsNow(playId(theme, tier))
