import type { ChestDrop, ChestOpenResult, ChestTier, Rarity } from '../../lib/rubies'
import { CHEST_DROPS, CHEST_ODDS, FRAGMENTS_NEED, FRAGMENT_DROP, FRAGMENT_TO_SHARDS, ODDS_TOTAL, PITY_AFTER, PITY_LEGEND_AFTER, RARITY_ORDER, fragmentCap, fragmentTopUp, rank, topOf } from './chestDrops'

/** Демо-бросок отдельно от таблиц: таблицы нужны на старте, а он лежал в стартовом наборе у всех (4 КБ, 25.12.2026). */

/* ── Демо: бросок на клиенте по тем же таблицам (только dev) ── */

type DemoItem = { code: string; name: string; slot: string; previewUrl: string | null; variant?: { name: string; color: string; from?: string } }
const DEMO_ITEMS: Record<Rarity, DemoItem[]> = {
  // v3: выпадает всё, флагманы тоже; верх держат шансы.
  COMMON: [
    { code: 'BAKE_DAY', name: 'Пекарский день', slot: 'EMOTE', previewUrl: null },
    { code: 'FOX_EARS', name: 'Лисьи ушки', slot: 'EARS', previewUrl: null },
  ],
  UNCOMMON: [{ code: 'KING_CROWN', name: 'Королевская корона', slot: 'HAT', previewUrl: 'https://cdn.millida.net/cosmetics/previews/KING_CROWN.5d97038503.png' }],
  RARE: [{ code: 'HEART_HALO', name: 'Сердечный нимб', slot: 'HAT', previewUrl: 'https://cdn.millida.net/cosmetics/previews/HEART_HALO.ab5e76b913.png' }],
  EPIC: [{ code: 'ANIME_LOVE', name: 'Аниме-любовь', slot: 'EMOTE', previewUrl: 'https://cdn.millida.net/cosmetics/previews/ANIME_LOVE.423952871d.png' }],
  LEGENDARY: [
    { code: 'ASTRAL_WINGS~gold', name: 'Астральные крылья солнца', slot: 'WINGS', previewUrl: 'https://cdn.millida.net/cosmetics/previews/ASTRAL_WINGS.f9fd93059b.png', variant: { name: 'gold', color: 'f5c542', from: '8a55d8' } },
  ],
  MYTHIC: [
    { code: 'ASTRAL_WINGS~rainbow', name: 'Астральные крылья радуги', slot: 'WINGS', previewUrl: 'https://cdn.millida.net/cosmetics/previews/ASTRAL_WINGS.f9fd93059b.png', variant: { name: 'rainbow', color: 'e04a4a' } },
  ],
  RELIC: [
    { code: 'VALKYRIE_WINGS~gold', name: 'Крылья валькирии солнца', slot: 'WINGS', previewUrl: null, variant: { name: 'gold', color: '111111' } },
  ],
}

/** Демо-прогресс фрагментов: что у игрока уже накоплено (по коду вещи). */
const DEMO_HAVE: Record<string, number> = { HEART_HALO: 22, ANIME_LOVE: 31, KING_CROWN: 9 }

function rollRarity(tier: ChestTier, v: number): Rarity {
  let cur = 0
  for (const r of RARITY_ORDER) {
    cur += CHEST_ODDS[tier][r]
    if (v * ODDS_TOTAL < cur) return r
  }
  return 'EPIC'
}

/** Демо-счётчики гарантии: живут в localStorage, как счётчики службы в базе. */
function demoPity(drops: ChestDrop[]): { epic: number; legend: number } {
  let c = { epic: 37, legend: 112 }
  try {
    c = { ...c, ...JSON.parse(localStorage.getItem('m-demo-pity') || '{}') }
  } catch {
    /* пусто */
  }
  const best = rank(topOf(drops))
  c.epic = best >= rank('EPIC') ? 0 : c.epic + 1
  c.legend = best >= rank('LEGENDARY') ? 0 : c.legend + 1
  try {
    localStorage.setItem('m-demo-pity', JSON.stringify(c))
  } catch {
    /* пусто */
  }
  return { epic: Math.max(1, PITY_AFTER - c.epic), legend: Math.max(1, PITY_LEGEND_AFTER - c.legend) }
}

/**
 * Демо-открытие: ответ в форме новой службы. `force` — редкость первой вещи
 * (для скриншотов эпического и легендарного тизера: `&chest-top=EPIC`).
 */
export function demoOpen(id: string, tier: ChestTier, force?: Rarity | null, whole = false): ChestOpenResult {
  const def = CHEST_DROPS[tier]
  const rnd = Math.random
  const bonus = def.shards[0] + Math.floor(rnd() * (def.shards[1] - def.shards[0] + 1))
  const drops: ChestDrop[] = bonus > 0 ? [{ kind: 'SHARDS', amount: bonus }] : []
  const progress = new Map<string, number>()
  let extra = 0
  for (let i = 0; i < def.items; i++) {
    const rarity = i === 0 && force && RARITY_ORDER.includes(force) ? force : rollRarity(tier, rnd())
    const pool = DEMO_ITEMS[rarity]
    const picked = pool[Math.floor(rnd() * pool.length)]!
    const { variant, ...item } = picked
    // Целая вещь — только первым слотом, демо бросает как бесплатный игрок; `&chest-whole=1` — для скриншота.
    if (i === 0 && (whole || rnd() * ODDS_TOTAL < def.wholeBp)) {
      drops.push({ kind: 'ITEM', rarity, item, variant: variant ?? null, duplicate: false, shards: 0 })
      continue
    }
    const [lo, hi] = FRAGMENT_DROP[rarity]
    const amount = Math.max(1, Math.round((lo + Math.floor(rnd() * (hi - lo + 1))) * def.pile))
    const need = FRAGMENTS_NEED[rarity]
    const before = progress.get(item.code) ?? DEMO_HAVE[item.code] ?? 0
    const total = before + amount
    const have = Math.max(before, Math.min(total, fragmentCap(rarity)))
    progress.set(item.code, have)
    const shards = (total - have) * FRAGMENT_TO_SHARDS[rarity]
    extra += shards
    drops.push({
      kind: 'FRAGMENTS',
      rarity,
      item,
      variant: variant ?? null,
      amount,
      have,
      need,
      completed: false,
      shards,
      topUp: fragmentTopUp(rarity, have),
    })
  }
  const pityLeft = demoPity(drops)
  const first = drops.find((d) => d.kind === 'FRAGMENTS' || d.kind === 'ITEM') as Extract<ChestDrop, { kind: 'FRAGMENTS' | 'ITEM' }>
  return {
    chestId: id,
    tier,
    rarity: first.rarity,
    item: first.item,
    duplicate: first.kind === 'FRAGMENTS' ? !first.completed : false,
    rubies: 0,
    shards: bonus + extra,
    pity: false,
    pityLeft,
    hits: def.hits,
    drops,
    proof: { serverSeedHash: 'demo', clientSeed: 'demo', nonce: 1, rolledValue: 0.5 },
  }
}
