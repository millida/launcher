/**
 * ДЕМО НАБОРОВ И КЕЙСОВ (?preview=user, только dev).
 *
 * Состав наборов, скидки, цены и шансы ящиков — копия службы
 * (trade-api/launcher/rubies/sets.catalog.ts, 23.12.2026); вещи, расцветки, имена,
 * редкости и цены — из живого каталога косметики (demoGoods.ts). Выдуман только
 * «мой» кошелёк и что уже куплено. Покупки живут в памяти вкладки.
 */
import { chargedNow, saleOnCase } from './demoSale'
import { plusOf, tierPct, type CaseContents, type CaseReward, type CaseDrop, type CaseOpened, type CaseOpenView, type CaseView, type ItemRef, type Rarity, type SetColorwayView, type SetTheme, type SetView } from '../../lib/rubies'
import { RARITY_NAME_SHORT, rarityRank } from './rarity'
import { goodsOf, inDemoShop, type DemoCatalogItem, type DemoGoods as Priced } from './demoGoods'
import { demoTier } from './demoShop'
import { getLocale } from '../../i18n'

interface SetDef {
  id: string
  title: string
  theme: SetTheme
  items: string[]
  /** Своя скидка набора вместо SET_DISCOUNT_PCT. */
  discountPct?: number
  /** Набор события: своя скидка, ни день, ни PLUS к ней не прибавляются. */
  event?: { pct: number; endsAt: string }
}

const SET_DEFS: SetDef[] = [
  { id: 'street_gator', title: 'Аллигатор', theme: 'street', items: ['MILLIDA_GATOR_HOOD', 'MILLIDA_GATOR_TOP', 'MILLIDA_GATOR_PANTS', 'MILLIDA_GATOR_PET'], discountPct: 40 },
  // Пламя
  { id: 'fire_lord', title: 'Повелитель огня', theme: 'flame', items: ['FIRE_HAIR_REMASTER', 'FIRE_EYES_REMASTER', 'FIRE_ARMOR_REMASTER', 'FIRE_FEET_REMASTER', 'FIRE_WINGS_REMASTER', 'FIRE_SWORD'] },
  { id: 'mixed_fire', title: 'Смешанное пламя', theme: 'flame', items: ['MIXED_FIRE_ARMOR_HELMET', 'MIXED_FIRE_EYES_REMASTER', 'MIXED_FIRE_ARMOR', 'MIXED_FIRE_FEET_REMASTER', 'MIXED_FIRE_WINGS_REMASTER'] },
  { id: 'soul_flame', title: 'Пламя душ', theme: 'flame', items: ['SOUL_FLAME_CROWN', 'SOUL_FLAME_HANDS', 'SOUL_FLAME_SHOES', 'SOUL_FLAME_WINGS', 'SOUL_FLAME_SCYTHE', 'SOUL_FLAME_AURA'] },
  { id: 'white_flame', title: 'Духовное пламя', theme: 'flame', items: ['WHITE_FLAME_FISTS', 'WHITE_FLAME_FEET', 'WHITE_FLAME_WINGS'] },
  { id: 'neon_rgb', title: 'Неон RGB', theme: 'flame', items: ['NEON_RGB_FLAME_CROWN', 'NEON_GLASSES', 'NEON_RGB_ROBE', 'NEON_RGB_PANTS', 'NEON_RGB_FIRE_FISTS', 'NEON_RGB_FIRE_FEET', 'NEON_RGB_WINGS', 'NEON_RGB_FLAME_BATTLE_AXE', 'NEON_RGB_FLAME_AURA'], discountPct: 36 },
  { id: 'magma', title: 'Магма', theme: 'flame', items: ['MAGMA_ARMOR_HELMET', 'MAGMA_ARMOR', 'MAGMA_HAMMER', 'MAGMA_WINGS'] },
  { id: 'heart', title: 'Влюблённое сердце', theme: 'flame', items: ['HEART_HALO', 'HEART_T_SHIRT', 'HEART_FIRE_FEET', 'HEART_FIRE_WINGS', 'HEART_PARTICLES'] },
  { id: 'lightning', title: 'Повелитель молний', theme: 'flame', items: ['LIGHTNING_SUIT', 'LIGHTNING_HANDS', 'LIGHTNING_SHOES', 'LIGHTNING_CHARGED'] },
  { id: 'agera', title: 'Агера', theme: 'flame', items: ['AGERA_HALO', 'AGERA_CAPE', 'AGERA_SPEAR'] },
  // Тьма
  { id: 'demon_lord', title: 'Демон-повелитель', theme: 'dark', items: ['DEMONIC_OVERLORD_HELMET', 'DEMONIC_OVERLORD_ARMOR', 'DEMONIC_OVERLORD_STAFF', 'DEMONIC_OVERLORD_WINGS', 'DEMONIC_AURA'] },
  { id: 'fallen_angel', title: 'Падший ангел', theme: 'dark', items: ['FALLEN_ANGEL_HELMET', 'FALLEN_ANGEL_ARMOR', 'FALLEN_ANGEL_SWORD', 'FALLEN_ANGEL_WINGS'] },
  { id: 'undead_lord', title: 'Повелитель нежити', theme: 'dark', items: ['UNDEAD_OVERLORD_HEAD', 'UNDEAD_OVERLORD_BODY', 'UNDEAD_SCYTHE'] },
  { id: 'warden', title: 'Странник-страж', theme: 'dark', items: ['WARDEN_WANDERER_HEAD', 'WARDEN_WANDERER_BODY', 'WARDEN_FEELERS'] },
  { id: 'ender', title: 'Сущность Края', theme: 'dark', items: ['ENDER_ENTITY_HEAD', 'ENDER_ENTITY_BODY', 'ENDER_EXCALIBUR', 'ENDER_ARMS', 'ENDER_GLIMMER'] },
  { id: 'gothic_knight', title: 'Готический рыцарь', theme: 'dark', items: ['GOTHIC_KNIGHT_HELMET_1', 'GOTHIC_KNIGHT_ARMOR_SET_1', 'GOTHIC_KNIGHT_BLADE_1', 'GOTHIC_WINGS_ALT'] },
  { id: 'hollow_guard', title: 'Полый страж', theme: 'dark', items: ['GOTHIC_KNIGHT_HELMET_2', 'GOTHIC_KNIGHT_ARMOR_SET_2', 'GOTHIC_KNIGHT_BLADE_2'] },
  { id: 'liminal', title: 'Лиминальный лазутчик', theme: 'dark', items: ['LIMINAL_LURKER_HEAD', 'LIMINAL_LURKER_BODY', 'LIMINAL_LURKER_BABY'] },
  // Будущее
  { id: 'thunder_knight', title: 'Грозовой рыцарь', theme: 'future', items: ['THUNDERBOLT_HELMET', 'THUNDERBOLT_ARMOR', 'THUNDERBOLT_BLADE'] },
  { id: 'sun_spirit', title: 'Дух солнца', theme: 'future', items: ['SUN_SPIRIT_HELMET', 'SUN_SPIRIT_ARMOR', 'SUN_SPIRIT_STAFF'] },
  { id: 'mech', title: 'Боевой мех', theme: 'future', items: ['MECH_HELMET', 'MECH_ARMOR', 'MECH_CANNON', 'MECH_WINGS'] },
  { id: 'hacker', title: 'Хакер', theme: 'future', items: ['HACKER_ARMOR', 'HACKER_SWORD', 'HACKER_WINGS', 'HACKER_AURA'] },
  { id: 'sci_fi', title: 'Космонавт', theme: 'future', items: ['SCI_FI_HELMET', 'SCI_FI_ARMOR', 'SCI_FI_BACKPACK'] },
  { id: 'ice', title: 'Ледяная магия', theme: 'future', items: ['ICE_CROWN', 'ICE_STAFF', 'ICE_SHOES', 'ICE_WINGS', 'ICE_MAGIC'] },
  // Уют
  { id: 'cat', title: 'Котик', theme: 'cozy', items: ['CAT_EARS', 'CAT_NOSE', 'CAT_COSTUME', 'CAT_TAIL'] },
  { id: 'dog', title: 'Пёс', theme: 'cozy', items: ['DOG_EARS', 'DOG_NOSE', 'DOG_ONESIE', 'DOG_BACKPACK'] },
  { id: 'dragon', title: 'Дракончик', theme: 'cozy', items: ['DRAGON_ONESIE', 'DRAGON_BACKPACK', 'DRAGON_WINGS'] },
  { id: 'dancing_dragon', title: 'Танцующий дракон', theme: 'cozy', items: ['DANCING_DRAGON_HEAD', 'DANCING_DRAGON_BODY', 'DANCING_DRAGON_TAIL'], discountPct: 44 },
  { id: 'summer', title: 'Лето', theme: 'cozy', items: ['SUMMER_SUNHAT', 'SUMMER_CURLS', 'SUMMER_SHADES', 'SUMMER_DRESS'] },
  { id: 'flower', title: 'Цветочная фея', theme: 'cozy', items: ['FLOWER_CROWN', 'FLOWER_IN_HAIR', 'FLOWER_WINGS', 'FLOWER_LEGS'] },
  { id: 'rain', title: 'Дождливый день', theme: 'cozy', items: ['RAIN_JACKET', 'RAIN_BOOTS', 'RAIN_PARTICLES'] },
  { id: 'basketball', title: 'Баскетболист', theme: 'cozy', items: ['BASKETBALL_JERSEY', 'BASKETBALL_SHORTS', 'BASKETBALL_SNEAKERS'] },
  { id: 'anime', title: 'Аниме-самурай', theme: 'cozy', items: ['ANIME_BUNS', 'ANIME_DRESS', 'DOUBLE_KATANA'] },
  { id: 'street_heist', title: 'Ограбление', theme: 'street', items: ['MILLIDA_ROBBER_BALACLAVA', 'MILLIDA_CASH_DUFFEL', 'MILLIDA_WANTED_STARS', 'MILLIDA_BIKER_JACKET', 'MILLIDA_BIKER_PANTS'] },
  { id: 'street_miami', title: 'Майами', theme: 'street', items: ['MILLIDA_FLORIDA_SHIRT', 'MILLIDA_NEON_AVIATORS', 'MILLIDA_BANDANA_BRAID', 'MILLIDA_FLAMINGO_PET'] },
  { id: 'street_jail', title: 'За решёткой', theme: 'street', items: ['MILLIDA_PRISON_SHIRT', 'MILLIDA_PRISON_PANTS', 'MILLIDA_WANTED_STARS'] },
  { id: 'street_patrol', title: 'Патруль', theme: 'street', items: ['MILLIDA_POLICE_CAR_COSTUME', 'MILLIDA_POLICE_SIREN_HAT', 'MILLIDA_NEON_AVIATORS'] },
]

const NEWYEAR_SET_EVENT = { pct: 30, endsAt: '2027-01-10T21:00:00.000Z' }
const NEWYEAR_STARTS_AT = '2026-11-30T21:00:00.000Z'
const NEWYEAR_SET_DEFS: SetDef[] = [
  { id: 'ny_frost', title: 'Дед Мороз', theme: 'cozy', items: ['MILLIDA_SANTA_CAP', 'SANTA_SUIT', 'MILLIDA_GIFT_SACK', 'WINTER_BOOTS'], event: NEWYEAR_SET_EVENT },
  { id: 'ny_tree', title: 'Ёлка', theme: 'cozy', items: ['MILLIDA_CHRISTMAS_TREE_HAT', 'HOLIDAY_TREE_ONESIE', 'MILLIDA_SNOW_GLOBE'], event: NEWYEAR_SET_EVENT },
  { id: 'ny_walk', title: 'Зимняя прогулка', theme: 'cozy', items: ['MILLIDA_KNIT_HAT', 'MILLIDA_WINTER_SCARF', 'WINTER_BOOTS', 'SNOW_PARTICLES'], event: NEWYEAR_SET_EVENT },
]

const SET_DISCOUNT_PCT = 20
/** Утешительные призы — зеркало sets.catalog службы (c8151757a): веса 40/25/10 осколками, 15/7/3 рубинами. */
type Prize = { kind: 'shards' | 'rubies'; amount: number; weight: number }
const prizes = /*@__NO_SIDE_EFFECTS__*/ (shards: [number, number, number], rubies: [number, number, number]): Prize[] => [
  { kind: 'shards', amount: shards[0], weight: 40 },
  { kind: 'shards', amount: shards[1], weight: 25 },
  { kind: 'shards', amount: shards[2], weight: 10 },
  { kind: 'rubies', amount: rubies[0], weight: 15 },
  { kind: 'rubies', amount: rubies[1], weight: 7 },
  { kind: 'rubies', amount: rubies[2], weight: 3 },
]
const CONSOLATION_490 = prizes([15, 30, 60], [20, 40, 80])
const CONSOLATION_1190 = prizes([40, 80, 160], [60, 120, 240])
const CONSOLATION_2490 = prizes([100, 200, 400], [150, 300, 600])
const CONSOLATION_SHARD_BOX = prizes([40, 80, 160], [30, 60, 120])
/** missPct и consolation как у службы: 0 на гарантии, 100 когда вещей не осталось. */
const missView = (def: CaseDef, guaranteed: boolean, none: boolean) => {
  const missPct = none ? 100 : guaranteed ? 0 : def.miss / 10
  const sum = def.prizes.reduce((n, p) => n + p.weight, 0)
  const kinds = ['rubies', 'shards'] as const
  const consolation = kinds.map((kind) => {
    const rows = def.prizes.filter((p) => p.kind === kind)
    const w = rows.reduce((n, p) => n + p.weight, 0)
    return { kind, min: Math.min(...rows.map((p) => p.amount)), max: Math.max(...rows.map((p) => p.amount)), chancePct: Math.round(((missPct * w) / sum) * 100) / 100 }
  })
  const bonus = kinds.map((kind) => ({ kind, ...bonusOf(def)[kind] }))
  return { missPct, consolation, bonus }
}
/** Бонус каждого открытия — по цене ящика. */
const bonusOf = (def: CaseDef) =>
  def.price >= 2000
    ? { shards: { min: 10, max: 20 }, rubies: { min: 20, max: 40 } }
    : def.price >= 1000
      ? { shards: { min: 8, max: 20 }, rubies: { min: 16, max: 40 } }
      : { shards: { min: 5, max: 20 }, rubies: { min: 10, max: 40 } }
/** Набор дня: ещё −25 % поверх скидки набора. */
const SET_OF_DAY_EXTRA_PCT = 25
/** Ящик дня −15 %, с PLUS не складывается: берётся меньшая из двух цен. */
const CASE_OF_DAY_PCT = 15
/** Бесплатный первый ящик: обычный ящик за рубины не дороже этой цены. */
const FREE_CASE_MAX_PRICE = 1630
const MULTI_EPIC = { count: 10, payFor: 10, floor: 'EPIC' as Rarity }
interface CaseDef {
  id: string
  title: string
  price: number
  currency?: 'shards'
  color: string
  odds: Partial<Record<Rarity, number>>
  /** Промах (дешёвая вещь и утешение), ‰. */
  miss: number
  prizes: Prize[]
  /** Гарантия раз в столько открытий; 0 — полосы гарантии нет. */
  pity: number
  pityFrom: Rarity
  /** Пол: что выпадает в каждом ящике как минимум. */
  floor: Rarity
  /** ×10: в десятке точно floor и выше. */
  multi?: { count: number; payFor: number; floor: Rarity }
  /** Какие вещи идут в ящик: места на теле; нет — весь магазин. */
  slots?: string[]
  /** Только вещи с этой меткой каталога. */
  tag?: string
  /** Ящик события: до какого времени продаётся. */
  endsAt?: string
}
const paid = { miss: 100, pity: 0, pityFrom: 'EPIC' as Rarity, floor: 'COMMON' as Rarity, prizes: CONSOLATION_1190, multi: MULTI_EPIC }
/** Ящики витрины службы: восемь за рубины, «Осколочный» и новогодний. */
const RUBY_CASES: CaseDef[] = /*@__PURE__*/ (() => ([
  { ...paid, id: 'starter', title: 'Входной ящик', price: 490, color: 'C7CCD6', odds: { COMMON: 797, UNCOMMON: 16, RARE: 6, EPIC: 178, LEGENDARY: 3 }, prizes: CONSOLATION_490, multi: undefined },
  { ...paid, id: 'wings', title: 'Ящик крыльев', price: 1600, color: 'F2F5FF', odds: { UNCOMMON: 257, RARE: 355, EPIC: 309, LEGENDARY: 31, MYTHIC: 48 }, slots: ['WINGS'] },
  { ...paid, id: 'pets', title: 'Ящик питомцев', price: 1600, color: 'FFC93D', odds: { RARE: 611, EPIC: 329, LEGENDARY: 19, MYTHIC: 41 }, slots: ['PET'] },
  { ...paid, id: 'capes', title: 'Ящик плащей', price: 1300, color: 'E8344E', odds: { UNCOMMON: 611, EPIC: 287, LEGENDARY: 95, MYTHIC: 7 }, slots: ['CAPE'] },
  { ...paid, id: 'hats', title: 'Ящик шапок', price: 930, color: '4ADE80', odds: { UNCOMMON: 598, RARE: 12, EPIC: 390 }, slots: ['HAT'] },
  { ...paid, id: 'effects', title: 'Ящик эффектов', price: 1300, color: 'B14DFF', odds: { UNCOMMON: 204, RARE: 407, EPIC: 344, LEGENDARY: 35, MYTHIC: 10 }, slots: ['EFFECT'] },
  { ...paid, id: 'emotes', title: 'Ящик эмоций', price: 1000, color: 'FF5FA8', odds: { UNCOMMON: 532, RARE: 79, EPIC: 384, MYTHIC: 5 }, slots: ['EMOTE'], multi: { count: 10, payFor: 10, floor: 'RARE' } },
  { ...paid, id: 'mythic', title: 'Мифический', price: 2800, color: 'FF2D55', odds: { UNCOMMON: 125, RARE: 380, EPIC: 220, LEGENDARY: 159, MYTHIC: 111, RELIC: 5 }, pityFrom: 'LEGENDARY', prizes: CONSOLATION_2490, multi: { count: 10, payFor: 10, floor: 'LEGENDARY' } },
]))()
const CASE_DEFS: CaseDef[] = /*@__PURE__*/ (() => ([
  ...RUBY_CASES,
  { id: 'shards', title: 'Осколочный', price: 1350, currency: 'shards', color: '3DE0C8', odds: { COMMON: 275, UNCOMMON: 285, RARE: 245, EPIC: 135, LEGENDARY: 60 }, miss: 150, prizes: CONSOLATION_SHARD_BOX, pity: 15, pityFrom: 'EPIC', floor: 'COMMON' },
  { ...paid, id: 'newyear', title: 'Новогодний', price: 2400, color: '4FB8FF', odds: { UNCOMMON: 76, RARE: 425, EPIC: 142, LEGENDARY: 357 }, prizes: CONSOLATION_2490, tag: 'winter', endsAt: NEWYEAR_SET_EVENT.endsAt },
]))()
/** Подпись гарантии как у службы (guaranteeOf). */
const guaranteeOf = (def: CaseDef) => ({
  minRarity: def.floor,
  label: def.floor === 'RARE' ? 'Редкая+ в каждом ящике' : def.floor === 'EPIC' ? 'Эпическая+ в каждом ящике' : def.id === 'emotes' ? 'Эмоция в каждом ящике' : 'Вещь в каждом ящике',
})
/** Сколько рубинов стоит осколок у службы. */
const SHARD_RUBY_RATE = 0.75
const freeEligible = (def: CaseDef) => !def.currency && def.price <= FREE_CASE_MAX_PRICE
/** Только dev: ?casepity=7 — счётчик гарантии уже на 7; ?caserar=LEGENDARY — главная вещь этой редкости (кадры апгрейда). */
function demoParam(k: string): string | null {
  return typeof location !== 'undefined' ? new URLSearchParams(location.search).get(k) : null
}
/** Только dev: ?nybundle — «Новогодний набор» (служба ещё выключена флагом). Коды — NY_BUNDLE_ITEMS службы. */
const DEMO_WINTER = /*@__PURE__*/ 'BUILD_A_SNOWMAN CANDY_CANE DEER_ANTLERS DEER_EARS HOLIDAY_TREE_ONESIE ICEBLOCK_HEAD ICE_CROWN ICE_SHOES ICE_STAFF ICE_WINGS MILLIDA_CHRISTMAS_TREE_HAT MILLIDA_ELF_HAT MILLIDA_GIFT_SACK MILLIDA_GLACIAL_CROWN MILLIDA_GOLDEN_SANTA_HAT MILLIDA_NEW_YEAR_TOP_HAT MILLIDA_PENGUIN_BEANIE MILLIDA_REINDEER_ANTLERS MILLIDA_SANTA_CAP MILLIDA_SNOWMAN_HEAD MILLIDA_SNOWMAN_SUIT MILLIDA_SNOW_GLOBE MILLIDA_WINTER_SCARF MILLIDA_YETI_HUNTER_HOOD MILLIDA_YETI_HUNTER_SPEARS NIHIL_PENGUIN PENGUIN REINDEER REINDEER_BACKPACK SANTA_HAT SANTA_SUIT SCARF SNOWMAN SNOWMAN_ONESIE SNOW_PARTICLES WINTER_BOOTS BABY_POLAR_BEAR EARMUFFS HOT_COCOA MILLIDA_FUR_PELT MILLIDA_KNIT_HAT MILLIDA_SKIS MILLIDA_SKI_HAT MILLIDA_USHANKA SK1ER_SKIS UGLY_SWEATER USHANKA_HAT Y2K_JACKET MILLIDA_KNIT_BEANIE'.split(' ')
const DEMO_BUNDLE_PRICE = 26_100
/** «Зимний образ» — NY_BUNDLE_LOOK службы: 7 вещей разных мест, 3 100. */
const DEMO_LOOK = ['MILLIDA_GOLDEN_SANTA_HAT', 'MILLIDA_WINTER_SCARF', 'UGLY_SWEATER', 'WINTER_BOOTS', 'MILLIDA_GIFT_SACK', 'REINDEER', 'HOT_COCOA']
const DEMO_LOOK_PRICE = 3_100
const DROP_RARITIES: Rarity[] = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']
const isTop = (r: Rarity, from: Rarity = 'EPIC') => rarityRank(r) >= rarityRank(from)
const round10 = (n: number) => Math.max(10, Math.round(n / 10) * 10)
const baseOf = (code: string) => code.split('~')[0]!
const fail = (text: string) => Promise.reject(new Error(text))

/** Порядок «дня» службы: первые четыре байта SHA-256 от строки. */
async function hashNum(text: string): Promise<number> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return new DataView(buf).getUint32(0)
}
async function shuffled<T extends string>(salt: string, ids: T[]): Promise<T[]> {
  const rows = await Promise.all(ids.map(async (id) => ({ id, n: await hashNum(salt + id) })))
  return rows.sort((a, b) => a.n - b.n).map((r) => r.id)
}

export function demoSets(deps: {
  catalog: () => Promise<DemoCatalogItem[]>
  wallet: { balance: number }
  /** Базовые коды вещей, которые уже «куплены» демо-игроком (все расцветки). */
  ownedBases: () => Promise<string[]>
  /** Осколки демо-игрока: тот же счёт, что у пропуска. */
  shards?: { have: () => Promise<number>; add: (n: number) => Promise<void> }
}) {
  /** Купленное в демо: коды вещей-расцветок. `&own=SANTA_HAT~green` — уже подаренное, через запятую. */
  const given = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('own')
  const bought = new Set<string>(given?.split(',').filter(Boolean))
  const pity = new Map<string, number>()
  /** Бесплатный первый ящик уже взят. */
  let freeTaken = false
  const sinceOf = (id: string) => pity.get(id) ?? Math.min(Number(demoParam('casepity')) || 0, Math.max(1, CASE_DEFS.find((d) => d.id === id)?.pity ?? 1) - 1)

  interface ResolvedSet {
    def: SetDef
    colorways: { name: string; color: string | null; items: Priced[] }[]
  }
  interface Built {
    /** Что продаётся, по коду вещи. */
    byBase: Map<string, Priced[]>
    /** Что выпадает из платных ящиков: продажное, реликвии и вещи только из ящика. */
    drops: Priced[]
    tags: Map<string, string[]>
    setOrder: string[]
    caseOrder: string[]
    resolved: ResolvedSet[]
    bases: Set<string>
  }
  let built: Promise<Built> | null = null

  const build = (): Promise<Built> => {
    if (!built)
      built = (async () => {
        const [cat, owned] = await Promise.all([deps.catalog(), deps.ownedBases()])
        const byBase = new Map<string, Priced[]>()
        const drops: Priced[] = []
        for (const x of cat) {
          if (!inDemoShop(x)) continue
          const goods = goodsOf(x)
          const sold = goods.filter((g) => g.price > 0 && g.item.rarity !== 'RELIC')
          if (sold.length) byBase.set(x.id, sold)
          drops.push(...goods.filter((g) => g.price > 0 || g.caseOnly || g.item.rarity === 'RELIC'))
        }
        const now = Date.now()
        const event = now >= Date.parse(NEWYEAR_STARTS_AT) && now < Date.parse(NEWYEAR_SET_EVENT.endsAt)
        const resolved: ResolvedSet[] = []
        for (const def of [...(event ? NEWYEAR_SET_DEFS : []), ...SET_DEFS]) {
          const parts = def.items.map((c) => byBase.get(c)).filter((l): l is Priced[] => !!l?.length)
          if (parts.length < 3) continue
          const multi = parts.filter((l) => l.length > 1)
          const names = multi.length
            ? multi[0]!.map((p) => p.variantName).filter((n) => n && multi.every((l) => l.some((p) => p.variantName === n)))
            : []
          const pick = (l: Priced[], n: string) => (l.length > 1 ? l.find((p) => p.variantName === n) : undefined) ?? l[0]!
          resolved.push({
            def,
            colorways: (names.length ? names : ['']).map((name) => {
              const items = parts.map((l) => pick(l, name))
              const colored = name ? items.find((p) => p.variantName === name && p.item.color) : undefined
              return { name, color: colored?.item.color || null, items }
            }),
          })
        }
        // Чтобы в гардеробе и в магазине было что показать: у двух наборов часть вещей уже есть, один собран.
        const seed = (n: number, count: number) => {
          const r = resolved.filter((x) => !x.def.event)[n]
          if (r) r.colorways[0]!.items.slice(0, count).forEach((p) => bought.add(p.item.code))
        }
        seed(1, 2)
        seed(3, 2)
        seed(9, 99)
        return {
          byBase,
          drops,
          tags: new Map(cat.map((x) => [x.id, x.tags ?? []])),
          resolved,
          bases: new Set(owned),
          setOrder: await shuffled('set-order:', resolved.filter((r) => !r.def.event).map((r) => r.def.id)),
          caseOrder: await shuffled('case-order:', RUBY_CASES.map((c) => c.id)),
        }
      })()
    built.catch(() => (built = null))
    return built
  }

  const isOwned = (b: Built, code: string) => bought.has(code) || b.bases.has(baseOf(code))

  const dayKey = () => Math.floor((Date.now() + 3 * 3_600_000) / 86_400_000)
  const refreshAt = () => new Date((dayKey() + 1) * 86_400_000 - 3 * 3_600_000).toISOString()

  const sets = async () => {
    const b = await build()
    const today = b.setOrder[dayKey() % Math.max(1, b.setOrder.length)]
    const tier = demoTier()
    const sub = tierPct(tier)
    const out: SetView[] = b.resolved.map((r) => {
      const ofDay = r.def.id === today
      const own = r.def.discountPct ?? SET_DISCOUNT_PCT
      // Набор события: лучшая из двух скидок, PLUS поверх не ложится.
      const pct = r.def.event ? Math.max(r.def.event.pct, sub) : ofDay ? 100 - Math.round(((100 - own) * (100 - SET_OF_DAY_EXTRA_PCT)) / 100) : own
      const colorways: SetColorwayView[] = r.colorways.map((c) => {
        const items = c.items.map((p) => ({ item: p.item, price: p.price, owned: isOwned(b, p.item.code) }))
        const full = items.reduce((n, p) => n + p.price, 0)
        const miss = items.filter((p) => !p.owned).reduce((n, p) => n + p.price, 0)
        const price = miss ? round10((miss * (100 - pct)) / 100) : 0
        return {
          name: c.name,
          color: c.color,
          items,
          fullPrice: round10(full),
          price: sub && price && !r.def.event ? round10((price * (100 - sub)) / 100) : price,
          discountPct: pct,
          have: items.filter((p) => p.owned).length,
          ...(!tier && price && !r.def.event ? { plusPrice: plusOf(price) } : {}),
        }
      })
      return { id: r.def.id, title: r.def.title, theme: r.def.theme, ofDay, ...(r.def.event ? { endsAt: r.def.event.endsAt } : {}), colorways }
    })
    const bundle = (id: string, title: string, codes: string[], offer: number): SetView | null => {
      const parts = codes.map((c) => b.byBase.get(c)?.[0]).filter((p): p is Priced => !!p)
      if (parts.length < 3) return null
      const items = parts.map((p) => ({ item: p.item, price: p.price, owned: isOwned(b, p.item.code) }))
      const sum = items.reduce((n, p) => n + p.price, 0)
      const miss = items.filter((p) => !p.owned).reduce((n, p) => n + p.price, 0)
      const base = Math.min(offer, sum)
      const own = miss ? Math.min(miss, Math.max(10, base - (sum - miss))) : 0
      const sub = tierPct(demoTier())
      return {
        id,
        title,
        theme: 'cozy',
        ofDay: false,
        bundle: true,
        endsAt: '2027-01-20T20:59:59.000Z',
        colorways: [{ name: '', color: null, items, fullPrice: base, price: sub && own ? round10((own * (100 - sub)) / 100) : own, discountPct: 0, have: items.filter((p) => p.owned).length }],
      }
    }
    if (demoParam('nybundle')) {
      const pair = [bundle('ny_look', 'Зимний образ', DEMO_LOOK, DEMO_LOOK_PRICE), bundle('ny_bundle', 'Вся зима', DEMO_WINTER, DEMO_BUNDLE_PRICE)]
      out.unshift(...pair.filter((x): x is SetView => !!x))
    }
    return { sets: out, refreshAt: refreshAt(), plusTier: demoTier() }
  }

  const buy = async (body: { setId?: string; colorway?: string; expect?: number }) => {
    const { sets: list } = await sets()
    const set = list.find((s) => s.id === body.setId)
    const way = set?.colorways.find((c) => c.name === (body.colorway || ''))
    if (!set || !way) return fail('Набора нет')
    if (way.price <= 0) return fail('Набор уже собран')
    if (body.expect !== way.price) return fail('Цена набора изменилась: обновите магазин')
    if (deps.wallet.balance < way.price) return fail('http 402')
    deps.wallet.balance -= way.price
    const granted = way.items.filter((p) => !p.owned).map((p) => p.item)
    granted.forEach((it) => bought.add(it.code))
    return { balance: deps.wallet.balance, price: way.price, granted }
  }

  /** Одна вещь из каталога: та же цена, что на карточке. Базовый код — первая расцветка. */
  const goodOf = (b: Built, code: string) => {
    const ways = b.byBase.get(baseOf(code)) ?? []
    return ways.find((p) => p.item.code === code) ?? (code === baseOf(code) ? ways[0] : undefined)
  }
  const quote = async (codes: string[]) => {
    const b = await build()
    const prices: Record<string, number | null> = {}
    const why: Record<string, 'owned' | 'off'> = {}
    for (const code of codes) {
      const hit = goodOf(b, code)
      prices[code] = hit && !isOwned(b, code) ? chargedNow(hit.price) : null
      if (prices[code] == null) why[code] = hit ? 'owned' : 'off'
    }
    return { prices, why }
  }
  const buyItem = async (code: string, expect = 0) => {
    const b = await build()
    const hit = goodOf(b, code)
    if (!hit || isOwned(b, code)) return fail('Эта вещь уже твоя или снята с продажи')
    const price = chargedNow(hit.price)
    if (expect && expect !== price) return fail('http 400: Цена вещи изменилась: обновите магазин')
    if (deps.wallet.balance < price) return fail('http 402')
    deps.wallet.balance -= price
    bought.add(code)
    return { balance: deps.wallet.balance, granted: [{ ...hit.item, code }] }
  }

  const poolOf = (b: Built, def: CaseDef): Priced[] =>
    b.drops.filter(
      (p) =>
        !!def.odds[p.item.rarity] &&
        // Вещь только из ящика не падает из входного и осколочного.
        !(p.caseOnly && (def.currency || def.id === 'starter')) &&
        (!def.slots || def.slots.includes(p.item.slot)) &&
        (!def.tag || !!b.tags.get(baseOf(p.item.code))?.includes(def.tag)),
    )

  const oddsOf = (b: Built, def: CaseDef, pool: Priced[], guaranteed: boolean) => {
    const rows = DROP_RARITIES.filter((r) => def.odds[r]).map((rarity) => {
      const all = pool.filter((p) => p.item.rarity === rarity)
      return { rarity, base: def.odds[rarity] || 0, left: all.filter((p) => !isOwned(b, p.item.code)).length, total: all.length }
    })
    const top = rows.filter((r) => isTop(r.rarity, def.pityFrom) && r.left > 0)
    const live = (guaranteed && top.length ? top : rows).filter((r) => r.left > 0)
    const sum = live.reduce((n, r) => n + r.base, 0)
    return rows.map((r) => ({
      rarity: r.rarity,
      weight: sum && live.includes(r) ? Math.round((r.base * 1000) / sum) : 0,
      left: r.left,
      total: r.total,
    }))
  }

  const guaranteedNow = (def: CaseDef) => def.pity > 0 && def.pity - sinceOf(def.id) <= 1

  /** Ящик дня: по кругу из ящиков за рубины, порядок службы. */
  const ofDayId = (b: Built) => b.caseOrder[dayKey() % b.caseOrder.length]
  /** Как casePrice службы: меньшая из скидки дня и подписки, не вместе. «Осколочный» без скидок. */
  const priceOf = (b: Built, def: CaseDef, tier = demoTier()) => {
    if (def.currency) return def.price
    const day = def.id === ofDayId(b) ? round10((def.price * (100 - CASE_OF_DAY_PCT)) / 100) : def.price
    const pct = tierPct(tier)
    const plus = pct ? round10((def.price * (100 - pct)) / 100) : def.price
    return Math.min(day, plus)
  }

  const cases = async () => {
    const b = await build()
    const tier = demoTier()
    const out: CaseView[] = CASE_DEFS.map((t) => {
      const pool = poolOf(b, t)
      const pityLeft = t.pity ? Math.max(1, t.pity - sinceOf(t.id)) : 0
      const price = priceOf(b, t, tier)
      return saleOnCase({
        id: t.id,
        title: t.title,
        price,
        basePrice: t.price,
        ...(tier || t.currency ? {} : { plusPrice: priceOf(b, t, 'PLUS') }),
        ofDay: t.id === ofDayId(b),
        color: t.color,
        odds: oddsOf(b, t, pool, pityLeft === 1),
        pityLeft,
        pity: t.pity,
        pityFrom: t.pityFrom,
        left: pool.filter((p) => !isOwned(b, p.item.code)).length,
        total: pool.length,
        // Как у службы: по одной вещи на базовый код, самые дорогие, и по
        // возможности из разных мест на теле.
        cover: (() => {
          const seenBase = new Set<string>()
          const uniq = [...pool]
            .sort((x, y) => y.price - x.price)
            .filter((p) => {
              const b = baseOf(p.item.code)
              if (seenBase.has(b)) return false
              seenBase.add(b)
              return true
            })
          const out: Priced[] = []
          for (const p of uniq) if (out.length < 3 && !out.some((o) => o.item.slot === p.item.slot)) out.push(p)
          for (const p of uniq) if (out.length < 3 && !out.includes(p)) out.push(p)
          return out.map((p) => p.item)
        })(),
        ...(t.slots ? { type: 'slot' as const } : t.tag ? { type: 'collection' as const } : {}),
        ...(t.endsAt ? { endsAt: t.endsAt } : {}),
        sets: [],
        ...missView(t, pityLeft === 1, !pool.some((p) => !isOwned(b, p.item.code))),
        cheapItem: true,
        currency: t.currency ?? ('rubies' as const),
        guarantee: guaranteeOf(t),
        multi: t.multi ? { count: t.multi.count, price: t.price * t.multi.payFor, basePrice: t.price * t.multi.count, floor: t.multi.floor } : null,
        freeAvailable: !freeTaken && freeEligible(t),
      })
    })
    // Лента последних редких выпадений: ники выдуманные, вещи — из пулов.
    const nicks = ['Kryptonite', 'Sanya_Mine', 'Tigrenok', 'xX_Nexus_Xx', 'Alina_Craft', 'Vovan4ik', 'Zefir']
    const drops: CaseDrop[] = []
    for (let i = 0; i < 10; i++) {
      const def = CASE_DEFS[(i * 3) % CASE_DEFS.length]!
      const top = poolOf(b, def).filter((p) => isTop(p.item.rarity)).sort((x, y) => y.price - x.price)
      const hit = top[(i * 5) % Math.max(1, top.length)]
      if (hit) drops.push({ nick: nicks[i % nicks.length]!, item: hit.item, caseId: def.id, at: new Date(Date.now() - (i + 1) * 340_000).toISOString() })
    }
    return { cases: out, drops, refreshAt: refreshAt(), ofDayPct: CASE_OF_DAY_PCT }
  }

  const contents = async (id: string): Promise<CaseContents> => {
    const b = await build()
    const def = CASE_DEFS.find((t) => t.id === id)
    if (!def) return fail('Кейса нет')
    const pool = poolOf(b, def)
    const odds = oddsOf(b, def, pool, false)
    return {
      id,
      ...missView(def, guaranteedNow(def), !pool.some((p) => !isOwned(b, p.item.code))),
      items: [...pool]
        .sort((x, y) => rarityRank(y.item.rarity) - rarityRank(x.item.rarity) || y.price - x.price)
        .map((p) => {
          const row = odds.find((o) => o.rarity === p.item.rarity)
          const owned = isOwned(b, p.item.code)
          return { item: p.item, owned, chance: owned || !row?.left ? 0 : Math.round((row.weight / 10 / row.left) * 100) / 100 }
        }),
    }
  }

  /** Бросок редкости по весам. */
  const pick = (odds: { rarity: Rarity; weight: number }[]): Rarity => {
    const sum = odds.reduce((n, o) => n + o.weight, 0)
    let at = Math.random() * sum
    for (const o of odds) {
      if (at < o.weight) return o.rarity
      at -= o.weight
    }
    return odds[odds.length - 1]!.rarity
  }
  /** Бонус каждого открытия: 1–3 мелочи рубинами и осколками. */
  const extras = (): CaseReward[] => {
    const n = 1 + Math.floor(Math.random() * 3)
    return Array.from({ length: n }, (_, i) =>
      i % 2 ? { kind: 'shards' as const, amount: 10 * (1 + Math.floor(Math.random() * 4)) } : { kind: 'rubies' as const, amount: 10 * (1 + Math.floor(Math.random() * 5)) },
    )
  }

  /**
   * Один ящик как caseOpen службы: на гарантии — pityFrom и выше, иначе промах
   * (дешёвая вещь + утешение) или вещь по шансам. `atLeast` — пол редкости
   * (бесплатный ящик: Редкая, последняя карта ×10: гарантия десятки).
   */
  const rollOne = (b: Built, def: CaseDef, pool: Priced[], atLeast?: Rarity): { open: CaseOpenView; item?: ItemRef } | null => {
    const guaranteed = guaranteedNow(def)
    let odds = oddsOf(b, def, pool, guaranteed).filter((o) => o.weight > 0)
    if (atLeast) {
      const up = odds.filter((o) => rarityRank(o.rarity) >= rarityRank(atLeast))
      if (up.length) odds = up
    }
    const forced = demoParam('caserar') as Rarity | null
    if (forced && odds.some((o) => o.rarity === forced)) odds = odds.filter((o) => o.rarity === forced)
    if (!odds.length) return null
    const forceMiss = demoParam('miss') === '1'
    if (!guaranteed && !atLeast && !forced && (forceMiss || Math.random() * 1000 < def.miss)) {
      const total = def.prizes.reduce((n, p) => n + p.weight, 0)
      let roll = Math.random() * total
      const prize = def.prizes.find((p) => (roll -= p.weight) < 0) ?? def.prizes[0]!
      const free = pool.filter((p) => !isOwned(b, p.item.code))
      const cheapPool = free.filter((p) => p.item.rarity === 'COMMON' || p.item.rarity === 'UNCOMMON')
      const from = cheapPool.length ? cheapPool : free
      const cheap = from[Math.floor(Math.random() * from.length)]
      const rewards: CaseReward[] = [...(cheap ? [{ kind: 'cheap' as const, item: cheap.item }] : []), { kind: prize.kind, amount: prize.amount }, ...extras().slice(0, 2)]
      if (cheap) bought.add(cheap.item.code)
      pity.set(def.id, sinceOf(def.id) + 1)
      return { open: { rewards, kind: cheap ? 'cheap' : prize.kind, top: false, ...(cheap ? { rarity: cheap.item.rarity } : {}) }, item: cheap?.item }
    }
    const rarity = pick(odds)
    const left = pool.filter((p) => p.item.rarity === rarity && !isOwned(b, p.item.code))
    const hit = left[Math.floor(Math.random() * left.length)]!
    bought.add(hit.item.code)
    const top = isTop(hit.item.rarity, def.pityFrom)
    pity.set(def.id, top ? 0 : sinceOf(def.id) + 1)
    return { open: { rewards: [{ kind: 'item', item: hit.item, rarityName: RARITY_NAME_SHORT[hit.item.rarity] }, ...extras()], kind: 'item', rarity: hit.item.rarity, top }, item: hit.item }
  }

  const open = async (body: { caseId?: string; requestId?: string; count?: number; free?: boolean }): Promise<CaseOpened> => {
    const b = await build()
    const def = CASE_DEFS.find((t) => t.id === body.caseId)
    if (!def) return fail('Кейса нет')
    const count = body.count === 10 ? 10 : 1
    const free = body.free === true
    if (free && (count !== 1 || !freeEligible(def))) return fail('Бесплатный ящик - один обычный ящик за рубины')
    if (free && freeTaken) return fail('Бесплатный ящик уже открыт')
    if (count === 10 && !def.multi) return fail('У этого ящика нет ×10')
    const pool = poolOf(b, def)
    if (!pool.some((p) => !isOwned(b, p.item.code))) return fail('У тебя уже всё из этого кейса')
    const price = free ? 0 : count === 10 ? def.price * def.multi!.payFor : priceOf(b, def)
    const byShards = def.currency === 'shards'
    if (!byShards) {
      if (deps.wallet.balance < price) return fail('http 402')
      deps.wallet.balance -= price
    } else if (deps.shards) {
      if ((await deps.shards.have()) < price) return fail('http 402')
      await deps.shards.add(-price)
    }
    if (free) freeTaken = true
    const floorRank = def.multi ? rarityRank(def.multi.floor) : 0
    const opens: CaseOpenView[] = []
    let reached = false
    let multiFloorUsed = false
    for (let i = 0; i < count; i++) {
      const last = count === 10 && i === count - 1 && !reached
      const got = rollOne(b, def, pool, free ? 'RARE' : last ? def.multi!.floor : undefined)
      if (!got) break
      if (last && got.item) multiFloorUsed = true
      if (got.open.kind === 'item' && got.open.rarity && rarityRank(got.open.rarity) >= floorRank) reached = true
      opens.push(got.open)
    }
    if (!opens.length) return fail('У тебя уже всё из этого кейса')
    let won = 0
    for (const o of opens)
      for (const r of o.rewards) {
        // Ящик за осколки рубинами не платит: служба отдаёт тот же приз осколками.
        if (byShards && r.kind === 'rubies') Object.assign(r, { kind: 'shards', amount: Math.ceil((r.amount ?? 0) / SHARD_RUBY_RATE) })
        if (r.kind === 'rubies') deps.wallet.balance += r.amount ?? 0
        if (r.kind === 'shards') won += r.amount ?? 0
      }
    if (won) await deps.shards?.add(won)
    const best = opens
      .map((o) => o.rarity)
      .filter((r): r is Rarity => !!r)
      .sort((x, y) => rarityRank(y) - rarityRank(x))[0]
    const lead = count === 1 ? opens[0]! : [...opens].sort((x, y) => rarityRank(y.rarity ?? 'COMMON') - rarityRank(x.rarity ?? 'COMMON'))[0]!
    const first = lead.rewards[0]
    return {
      balance: deps.wallet.balance,
      price,
      count: opens.length,
      opens,
      ...(best ? { best } : {}),
      multiFloorUsed,
      rewards: count === 1 ? lead.rewards : opens.flatMap((o) => o.rewards),
      kind: lead.kind,
      item: first?.item,
      amount: lead.kind === 'cheap' ? lead.rewards[1]?.amount : first?.amount,
      ...(first?.item ? { rarityName: RARITY_NAME_SHORT[first.item.rarity] } : {}),
      top: opens.some((o) => o.top),
      pityLeft: def.pity ? Math.max(1, def.pity - sinceOf(def.id)) : 0,
    }
  }

  /** Права демо-игрока для /cosmetics/owned: вещи-расцветки, купленные наборами и кейсами. */
  const boughtVariants = (): Record<string, string[]> => {
    const out: Record<string, string[]> = {}
    for (const code of bought) {
      const [base, name] = code.split('~')
      if (name) (out[base!] ||= []).push(name)
    }
    return out
  }
  /** Когда получено, секунды: купленное позже — новее. */
  const since = (): Record<string, number> => Object.fromEntries([...bought].map((code, i) => [code, Math.floor(Date.now() / 1000) - (bought.size - i)]))
  const boughtBases = () => [...new Set([...bought].map(baseOf))]

  return { sets, buy, quote, buyItem, cases, contents, open, boughtBases, boughtVariants, since, ready: () => build().then(() => undefined) }
}

/** Названия наборов и ящиков в показе не на русском: настоящие переводит служба, демо отвечает само. */
const EN_TITLES: Record<string, string> = {
  street_gator: 'Alligator',
  fire_lord: 'Fire Lord',
  mixed_fire: 'Mixed Flame',
  soul_flame: 'Soul Flame',
  white_flame: 'Spirit Flame',
  neon_rgb: 'RGB Neon',
  magma: 'Magma',
  heart: 'Loving Heart',
  lightning: 'Lightning Lord',
  agera: 'Agera',
  demon_lord: 'Demon Overlord',
  fallen_angel: 'Fallen Angel',
  undead_lord: 'Undead Lord',
  warden: 'Warden Wanderer',
  ender: 'Ender Being',
  gothic_knight: 'Gothic Knight',
  hollow_guard: 'Hollow Guard',
  liminal: 'Liminal Scout',
  thunder_knight: 'Thunder Knight',
  sun_spirit: 'Sun Spirit',
  mech: 'Battle Mech',
  hacker: 'Hacker',
  sci_fi: 'Astronaut',
  ice: 'Ice Magic',
  cat: 'Kitty',
  dog: 'Doggy',
  dragon: 'Little Dragon',
  dancing_dragon: 'Dancing Dragon',
  summer: 'Summer',
  flower: 'Flower Fairy',
  rain: 'Rainy Day',
  basketball: 'Basketball Player',
  anime: 'Anime Samurai',
  street_heist: 'Heist',
  street_miami: 'Miami',
  street_jail: 'Behind Bars',
  street_patrol: 'Patrol',
  ny_frost: 'Santa',
  ny_tree: 'Christmas Tree',
  ny_walk: 'Winter Walk',
  starter: 'Starter chest',
  wings: 'Wings chest',
  pets: 'Pets chest',
  capes: 'Capes chest',
  hats: 'Hats chest',
  effects: 'Effects chest',
  emotes: 'Emotes chest',
  mythic: 'Mythic',
  shards: 'Shard chest',
  newyear: 'New Year',
}
export function demoTitles<T>(answer: T): T {
  if (getLocale() === 'ru' || !answer || typeof answer !== 'object') return answer
  if (Array.isArray(answer)) return answer.map(demoTitles) as T
  const o = Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, demoTitles(v)])) as Record<string, unknown>
  if (typeof o.title === 'string' && typeof o.id === 'string' && EN_TITLES[o.id]) o.title = EN_TITLES[o.id]
  return o as T
}
