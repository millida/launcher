import { profile, season } from './demoEconomy.mjs'
import { chestTier, FINAL_SLOT, type CupService, type House, type Player, type Product, type Season, type Snapshot, type Standing } from './types'
import { quests } from './quests'

// Scenario fixtures, not a source of live entitlements or a projected winning formula.
const day = (date: number) => Date.UTC(2027, 0, date, -3)
const goods = [
  ['shards', 25, 10, 4], ['common', 1, 20, 3], ['rare', 1, 45, 2], ['epic', 1, 90, 1],
] as const
// Branch fixture: main-shop items for Cup coins in 8 price positions, cheapest first. The list does not change on
// its own: the player pays a few coins to draw a new one. A bought position stays with its item until the event
// ends; the final (legendary) position does not stay: once bought it is replaced on the next draw.
// Stand prices, not approved ones; MYTHIC stays out of the event shop.
export const REROLL_PRICE = 5
// Moving to another house, once a season. The fewer members a house has, the cheaper it is to move in: the base price
// plus a step for every house with fewer members. Stand prices in rubies, not approved ones.
export const SWITCH_BASE = 149
export const SWITCH_STEP = 100
export function switchPrices(monthly: Standing[]): number[] {
  return houses.map((h) => {
    const members = monthly.find((s) => s.house === h)?.members ?? 0
    return SWITCH_BASE + SWITCH_STEP * monthly.filter((s) => s.members < members).length
  })
}
// Для старых тестовых данных без рубиновой цены оставляем ориентир по редкости.
const POSITION_PRICE: Record<string, number> = { COMMON: 10, UNCOMMON: 20, RARE: 30, EPIC: 50, LEGENDARY: 80 }
const DEFAULT_SEED = 202701
const HISTORY_SIZE = 4
const FINAL_MIN_RUBIES = 2000
const SLOT_COUNT: Record<string, number> = { COMMON: 2, UNCOMMON: 2, RARE: 2, EPIC: 1, LEGENDARY: 1 }
export const coinPrice = (rarity: string, rubies?: number) =>
  rubies && rubies > 0 ? Math.ceil(rubies / 40) : POSITION_PRICE[rarity]!
type CatalogEntry = { id: string; name: string; slot: string; preview?: string | null; access?: string; priceRubies?: number | null; rarity?: string | null; staffOnly?: boolean }
export async function rotationPool(locale: string): Promise<Product[]> {
  const { api } = await import('../../lib/api')
  // Without the catalog the Cup still opens, only the rotation section stays empty.
  // A slow catalog must not hold the Cup either: after 8 s the branch opens empty.
  const late = <T,>(fallback: T) => new Promise<T>((resolve) => setTimeout(() => resolve(fallback), 8000))
  const [catalog, owned] = await Promise.all([
    Promise.race([api<{ items?: CatalogEntry[] }>('/cosmetics/catalog?lang=' + encodeURIComponent(locale)).catch(() => ({ items: [] as CatalogEntry[] })), late({ items: [] as CatalogEntry[] })]),
    Promise.race([api<{ items?: string[] }>('/cosmetics/owned').catch(() => ({ items: [] as string[] })), late({ items: [] as string[] })]),
  ])
  const mine = new Set(owned.items ?? [])
  return (catalog.items ?? []).flatMap((x) => {
    const rarity = x.rarity ?? ''
    const rubies = x.priceRubies ?? 0
    if (!POSITION_PRICE[rarity] || x.staffOnly || x.access !== 'PURCHASE' || rubies <= 0 || !x.preview || x.id.startsWith('HP26_')) return []
    // Owned items are marked, the season pool below leaves them out.
    return [{ code: x.id, price: coinPrice(rarity, rubies), quantity: 1, limit: 1, left: mine.has(x.id) ? 0 : 1, rotation: true, cosmetic: { slot: x.slot, preview: x.preview, names: { [locale]: x.name }, rarity, rubies } }]
  })
}
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function shuffle<T>(list: T[], random: () => number) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!]
  }
  return list
}
// Пул сезона не меняется после покупки. Один код может занять только одну позицию.
export function seasonPool(pool: Product[]): Record<string, Product[]> {
  const unique = new Map(pool.map(p => [p.code, p]))
  const sorted = [...unique.values()].filter(p => p.left > 0).sort((a, b) => a.code < b.code ? -1 : 1)
  return Object.fromEntries(Object.keys(SLOT_COUNT).map(rarity => [rarity,
    sorted.filter(p => p.cosmetic?.rarity === rarity)]))
}

export function drawOffer(
  pool: Product[], draw: number, locked: Record<string, Product> = {}, gone: ReadonlySet<string> = new Set(),
  previous: Product[] = [], seed = DEFAULT_SEED,
): Product[] {
  const taken = new Set([...gone, ...Object.values(locked).map(p => p.code)])
  // История идёт от старых витрин к новым. При дефиците возвращаем самые давние вещи.
  const lastSeen = new Map(previous.map((p, index) => [p.code, index + 1]))
  const random = seeded(seed ^ Math.imul(draw + 1, 0x9e3779b1))
  // Стабильная сортировка сохраняет случайный порядок внутри каждой группы.
  const repeat = (p: Product) => lastSeen.get(p.code) ?? 0
  const available = shuffle(Object.values(seasonPool(pool)).flat().filter(p => !taken.has(p.code)), random)
    .sort((a, b) => repeat(a) - repeat(b))
  const lastPrice = new Map(previous.map(p => [p.slot, p.price]))
  const cost = (p: Product) => coinPrice(p.cosmetic!.rarity!, p.cosmetic!.rubies)
  // Не жертвуем защитой от повторов ради смены цены.
  function pick(slot: string, matches: (p: Product) => boolean) {
    const index = available.findIndex(p => !repeat(p) && matches(p) && cost(p) !== lastPrice.get(slot))
    return index >= 0 ? index : available.findIndex(matches)
  }
  const items: Product[] = []
  function add(slot: string, index: number) {
    const item = available.splice(index, 1)[0]!
    items.push({ ...item, slot, price: cost(item) })
  }
  const free: string[] = []
  // Финал определяется рубиновой ценой, а не только меткой редкости.
  const premium = (p: Product) => (p.cosmetic?.rubies ?? 0) >= FINAL_MIN_RUBIES
  const finalIndex = locked[FINAL_SLOT] ? -1 : pick(FINAL_SLOT, premium)
  if (finalIndex >= 0) {
    add(FINAL_SLOT, finalIndex)
  }
  for (const [rarity, count] of Object.entries(SLOT_COUNT)) {
    for (let j = 0; j < count; j++) {
      const slot = `${rarity}:${j}`
      if (slot === FINAL_SLOT && finalIndex >= 0) continue
      const kept = locked[slot]
      if (kept) { items.push({ ...kept, slot, left: 0, locked: true }); continue }
      const matches = (p: Product) => p.cosmetic?.rarity === rarity
      let index = pick(slot, p => matches(p) && !premium(p) && !repeat(p))
      if (index < 0) index = pick(slot, matches)
      if (index < 0) free.push(slot)
      else add(slot, index)
    }
  }
  // Сначала заполняем родные позиции, затем ищем замену с ближайшей ценой.
  for (const slot of free) {
    if (!available.length) break
    const price = coinPrice(slot.split(':')[0]!)
    const gap = (p: Product) => Math.abs(cost(p) - price)
    available.sort((a, b) => repeat(a) - repeat(b) || gap(a) - gap(b))
    add(slot, 0)
  }
  return items.sort((a, b) => a.price - b.price || (a.slot! < b.slot! ? -1 : 1))
}
export function least(counts: number[], random: () => number): House {
  const min = Math.min(...counts)
  const choices = counts.flatMap((n, i) => n === min ? [i] : [])
  return choices[Math.floor(random() * choices.length)] as House
}
const houses: House[] = [0,1,2,3]
function stats(week: boolean): Standing[] {
  return houses.map(house => {
    const active = (week ? [492,503,451,495] : [599,601,582,599])[house]
    const top = (week ? 39 : 113) + 2 * house
    return { house, members: [652,640,618,631][house], active, points: (week ? [18220,19306,17834,18950] : [42812,42108,40371,41992])[house],
      distribution: [active - 240 - top, 240, top] }
  })
}
// The January season as the stand runs it: four rounds (MSK), a prize per round, the top-10 cape, the profile banner.
const SEASON: Season = {
  id: 'hp26-2027-01', month: '2027-01',
  rounds: [[1, 8, 'scarf'], [8, 15, 'hat'], [15, 22, 'book'], [22, 32, 'aura']].map(([start, end, prize]) => ({ start: day(start as number), end: day(end as number), prize: prize as string })),
  champion: 'cape',
  banner: { prize: 'banner', points: 10 },
}
const names = ['LunarInk','Redwood','Sova','Astralis','ColdTea','Snowberry','Mayflower','Druid','Ember','Nocturne']
function fixture(scenario: string, pool: Product[], seed: number): Snapshot {
  const n = scenario === 'balance' ? 6 : scenario === 'regular' ? 5 : 0
  const budget = n ? season(profile([n,n,n,n], 3)) : null
  const finished = ['final','closed','loss'].includes(scenario)
  const fresh = ['new','zero','guest','join-error'].includes(scenario)
  const round = finished || budget ? 4 : scenario === 'week' ? 3 : scenario === 'first' ? 1 : 2
  const house = ['new','guest','join-error'].includes(scenario) ? null : houses.find(i => scenario === `house${i+1}`) ?? 1
  const place = scenario === 'first-place' ? 1 : scenario === 'tenth' ? 10 : scenario === 'final' ? 3 : 47
  const points = budget ? budget.points : fresh ? 0 : place <= 10 ? 600 - place * 12 : scenario === 'rich' ? 1800 : scenario === 'complete' ? 450 : 182
  const coins = budget ? budget.coins : scenario === 'poor' ? 4 : scenario === 'exact' ? 10 : fresh ? 0 : points - 40
  const ranking: Player[] = names.map((nick,i) => ({ nick, house: houses[i%4], points: (scenario==='rich'?2600:600)-(i+1)*12, place:i+1 }))
  if (house !== null && points) ranking[Math.min(place-1,10)] = {nick:scenario==='long'?'NightOfTheNorthernLightsAndFallingStars':'Daniil', house, place, points, me:true}
  const date = budget ? 21+n : finished ? scenario==='closed' ? 36 : 32 : [0,5,11,15][round]
  const tasks = quests().map((q,i) => ({ ...q, progress: fresh || q.pending ? 0 : scenario==='complete' || q.id==='banner' ? q.target :
    q.minutes ? Math.min(q.target, q.id==='friend'?18:102) : q.repeat ? 4 : Math.floor(q.target * ((i+1)%4)/3),
    pending: q.pending || (scenario==='pending' && i===1) }))
  if (budget) {
    const progress: Record<string, number> = {
      hour: 60, three: 180, five: 180, chest: 3, 'week-days-three': 3, 'week-days-five': 5,
      'week-dailies': 5, 'week-hours': 600, 'week-chests': 5, banner: 10, 'season-days-ten': 10,
      'season-days-twenty': 20, 'season-dailies': 20, 'season-rounds': 4,
    }
    for (const task of tasks) task.progress = progress[task.id] ?? 0
  }
  const now = day(date)+43_200_000
  // `bought`: three positions were bought from earlier lists and stay put; the player has drawn three times.
  const locked: Record<string, Product> = {}
  const draw = scenario === 'bought' ? 3 : 0
  if (scenario === 'bought') for (const [slot, back] of [['COMMON:0', 0], ['UNCOMMON:1', 1], ['RARE:0', 2]] as const) {
    const earlier = drawOffer(pool, back, locked, undefined, [], seed).find((p) => p.slot === slot)
    if (earlier && !earlier.locked) locked[slot] = earlier
  }
  const offer = drawOffer(pool, draw, locked, undefined, [], seed)
  const base = goods.map(([code,quantity,price,limit])=>({code,quantity,price,limit,left:scenario==='limit'?0:limit}))
  return { season: SEASON, revision: 1, now, reset:day(date+1), ends:day([0,8,15,22,32][round]), seasonEnd:day(32), shopEnd:day(35),
    round, finished, closed:scenario==='closed', house, points, coins, week: budget ? n*8+21 : Math.min(points,62), tasks,
    shop:[...base,...offer.map(p=>scenario==='owned'?{...p,left:0}:p)], draw, rerollPrice:budget || fresh || scenario==='first' || scenario==='week' ? 0 : REROLL_PRICE, switchPrices:switchPrices(stats(false)), switched:scenario==='switched', weekly:stats(true),monthly:stats(false),ranking:scenario==='empty'?[]:ranking,
    inventory:{}, prizes:scenario==='final'?['banner','aura','cape']:points?['banner']:[],
    winners:finished?[0,2,3,scenario==='final'?house:0]:[round>1?0:null,round>2?2:null,round>3?3:null,null], champion:finished?scenario==='final'?house:0:null }
}

// `spend`: takes rubies from the player's wallet, false when there are not enough (the demo wallet on the stand).
export function createDemo(scenario: string, pool: Product[], random = Math.random, spend: (rubies: number) => boolean = () => true, seed = DEFAULT_SEED, grantChest?: (chest: import('../../lib/rubies').PendingChest) => void): CupService {
  let data = fixture(scenario, pool, seed)
  const requests = new Map<string,string>()
  // Branch state behind the list: kept positions and every rotation item bought so far.
  const locked: Record<string, Product> = Object.fromEntries(data.shop.filter(p=>p.locked&&p.slot).map(p=>[p.slot!,p]))
  const gone = new Set(data.shop.filter(p=>p.rotation&&p.left<=0).map(p=>p.code))
  const history: Product[][] = [data.shop.filter(p => p.rotation)]
  let fail = true
  function failOnce(mode: string) {
    if (scenario === mode && fail) { fail=false; throw 'network' }
  }
  return {
    async read() { failOnce('error'); return data },
    async join() {
      failOnce('join-error')
      if (data.house !== null) return data
      const house = least(data.monthly.map(h=>h.members),random)
      const add = (h:Standing) => h.house===house ? {...h,members:h.members+1}:h
      data={...data,house,revision:data.revision+1,weekly:data.weekly.map(add),monthly:data.monthly.map(add)}
      return data
    },
    async receipt(id) { return requests.has(id) ? data : null },
    async buy({code,price,requestId}) {
      if (scenario==='slow') await new Promise(resolve=>setTimeout(resolve,2000))
      failOnce('buy-error')
      const previous=requests.get(requestId)
      if (previous) {
        if (previous!==`${code}:${price}`) throw 'changed'
        return data
      }
      if (data.closed || data.house===null) throw 'closed'
      const product=data.shop.find(p=>p.code===code)
      if (!product || product.price!==price || !requestId) throw 'changed'
      if (product.left<=0) throw 'limit'
      if (data.coins<price) throw 'funds'
      if (code==='shards' && scenario==='wallet') throw 'wallet'
      requests.set(requestId,`${code}:${price}`)
      const inventory = { ...data.inventory, [code]: (data.inventory[code] ?? 0) + product.quantity }
      // Every bought position stays, except the final one: it is replaced on the next draw.
      const keep = product.rotation && product.slot !== FINAL_SLOT
      if (product.rotation) gone.add(code)
      if (keep && product.slot) locked[product.slot] = product
      data={...data,inventory,revision:data.revision+1,coins:data.coins-price,shop:data.shop.map(p=>p===product?{...p,left:p.left-1,...(keep?{locked:true}:{})}:p)}
      const tier = chestTier(code)
      if (tier) grantChest?.({ id: `cup-${crypto.randomUUID()}`, tier, source: 'cup', title: '', createdAt: new Date(data.now).toISOString() })
      failOnce('disconnect')
      return data
    },
    async reroll({price,requestId}) {
      failOnce('reroll-error')
      const previous=requests.get(requestId)
      if (previous) {
        if (previous!=='reroll:'+price) throw 'changed'
        return data
      }
      if (data.closed || data.house===null) throw 'closed'
      if (price!==data.rerollPrice || !requestId) throw 'changed'
      if (data.coins<price) throw 'funds'
      requests.set(requestId,'reroll:'+price)
      const draw=data.draw+1
      const offer=drawOffer(pool,draw,locked,gone,history.flat(),seed)
      history.push(offer)
      if (history.length > HISTORY_SIZE) history.shift()
      data={...data,draw,rerollPrice:REROLL_PRICE,revision:data.revision+1,coins:data.coins-price,shop:[...data.shop.filter(p=>!p.rotation),...offer]}
      return data
    },
    async switchHouse({house,price,requestId}) {
      failOnce('switch-error')
      const previous=requests.get(requestId)
      if (previous) {
        if (previous!==`switch:${house}:${price}`) throw 'changed'
        return data
      }
      if (data.closed || data.finished || data.house===null) throw 'closed'
      if (data.switched) throw 'limit'
      if (!houses.includes(house) || house===data.house || price!==data.switchPrices[house] || !requestId) throw 'changed'
      if (scenario==='poor-rubies' || !spend(price)) throw 'funds'
      requests.set(requestId,`switch:${house}:${price}`)
      const from=data.house
      // Members move; the points already earned stay with the old house.
      const move=(h:Standing)=>h.house===from?{...h,members:h.members-1}:h.house===house?{...h,members:h.members+1}:h
      const monthly=data.monthly.map(move)
      data={...data,house,switched:true,revision:data.revision+1,weekly:data.weekly.map(move),monthly,switchPrices:switchPrices(monthly),
        ranking:data.ranking.map(p=>p.me?{...p,house}:p)}
      return data
    },
  }
}
