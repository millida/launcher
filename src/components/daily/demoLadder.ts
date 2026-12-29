import type { DailyClaim, DailyLadder, DailyStatus, DailyTrackDay, GrantedReward, LadderStep, Rarity, Reward } from '../../lib/rubies'

const range = /*@__NO_SIDE_EFFECTS__*/ (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/**
 * ТОЛЬКО DEV: ответ календаря v3 (огонёк и вехи) так, как его считает служба (ruby-daily.service.ts,
 * ny-streak.ts, ny-calendar.config.ts ветки feat/ny-streak-ladder-1201). Цены — каталог 29.11, ≈ — оценка по редкости.
 *
 * Адрес: `?preview=user&nyfire=<сценарий>[&plus=plus]`. Сценарии: zero (огонёк 0, до первого входа), day1, fire5,
 * burned (пропуск 16-го, можно вернуть), restored, late (опоздал на день), lost (пропуск неделю), final (21-й огонёк),
 * diamond (с `&plus=diamond`: всё выдано сразу), shifted (часы службы на 31-м: огонёк 31), now (сегодняшний день и
 * все 31 клетка живого календаря прода).
 */
type Row = 'free' | 'plus'
type Def = { code: string; name: string; rarity: Rarity; slot: string; value: number; estimated?: boolean }

const it = /*@__NO_SIDE_EFFECTS__*/ (code: string, name: string, slot: string, rarity: Rarity, value: number, estimated = false): Def => ({ code, name, slot, rarity, value, estimated })
const NEW = 11_200

const LADDER: { at: number; free: Def[]; plus: Def[] }[] = [
  { at: 1, free: [it('SANTA_HAT', 'Шапка Деда Мороза', 'HAT', 'COMMON', 150)], plus: [it('MILLIDA_GOLDEN_SANTA_HAT', 'Золотая шапка Деда Мороза', 'HAT', 'RARE', 700)] },
  { at: 2, free: [it('MILLIDA_USHANKA', 'Ушанка', 'HAT', 'UNCOMMON', 350)], plus: [it('MILLIDA_FROST_MAGE_HELMET', 'Шлем ледяного мага', 'HEAD', 'EPIC', 1400)] },
  { at: 3, free: [it('REINDEER', 'Олень', 'PET', 'RARE', 700)], plus: [it('MILLIDA_SNOW_GLOBE', 'Снежный шар', 'BACK', 'EPIC', 1400)] },
  { at: 5, free: [it('NIHIL_PENGUIN', 'Танец пингвина', 'EMOTE', 'RARE', 700)], plus: [it('ICE_MAGIC', 'Ледяная магия', 'EFFECT', 'EPIC', 1400)] },
  {
    at: 7,
    free: [it('MILLIDA_SNOWMAN_SUIT', 'Костюм снеговика', 'FULL_BODY', 'EPIC', 1400)],
    plus: [it('REINDEER_BACKPACK', 'Рюкзак оленя', 'BACK', 'RARE', 700), it('MILLIDA_CHRISTMAS_TREE_HAT', 'Шапка-ёлка', 'HAT', 'RARE', 700)],
  },
  { at: 10, free: [it('MILLIDA_GLACIAL_CROWN', 'Ледниковая корона', 'HAT', 'EPIC', 1400)], plus: [it('MILLIDA_GLACIAL_WINGS', 'Ледниковые крылья', 'WINGS', 'LEGENDARY', 2800)] },
  { at: 12, free: [it('BABY_POLAR_BEAR', 'Белый медвежонок', 'PET', 'LEGENDARY', 2800)], plus: [it('AURORA_BOREALIS', 'Северное сияние', 'EFFECT', 'LEGENDARY', 2800)] },
  { at: 14, free: [it('NY26_GARLAND', 'Гирлянда', 'ACCESSORY', 'RELIC', NEW, true)], plus: [it('NY26_FROST_CLOAK', 'Плащ Снежной королевы', 'CAPE', 'RELIC', NEW, true)] },
  { at: 17, free: [it('NY26_BULLFINCH', 'Снегирь на плече', 'SHOULDERS', 'RELIC', NEW, true)], plus: [it('NY26_NUTCRACKER_SUIT', 'Костюм Щелкунчика', 'FULL_BODY', 'RELIC', NEW, true)] },
  { at: 21, free: [it('NY26_ANGEL_WINGS', 'Крылья снежного ангела', 'WINGS', 'RELIC', NEW, true)], plus: [it('NY26_FIREWORKS_AURA', 'Новогодний салют', 'EFFECT', 'RELIC', NEW, true)] },
]
const FINAL = 21

/** День декабря по Москве; не декабрь — 27-е. */
const TODAY = /*@__PURE__*/ ((d) => (d.getUTCMonth() === 11 ? d.getUTCDate() : 27))(new Date(Date.now() + 3 * 3_600_000))

const SCENARIOS: Record<string, { today: number; days: number[]; claimed: number[]; covered?: number[] }> = /*@__PURE__*/ (() => ({
  zero: { today: 1, days: [], claimed: [] },
  day1: { today: 1, days: [1], claimed: [] },
  fire5: { today: 5, days: [1, 2, 3, 4, 5], claimed: [1, 2, 3] },
  burned: { today: 17, days: [...range(1, 15), 17], claimed: [1, 2, 3, 5, 7, 10, 12] },
  restored: { today: 17, days: [...range(1, 15), 17], claimed: [1, 2, 3, 5, 7, 10, 12], covered: [16] },
  late: { today: 2, days: [2], claimed: [] },
  lost: { today: 15, days: [1, 2, 3, 4, 12, 13, 14, 15], claimed: [1, 2, 3] },
  final: { today: 21, days: range(1, 21), claimed: [1, 2, 3, 5, 7, 10, 12, 14, 17] },
  diamond: { today: 3, days: [3], claimed: [] },
  now: { today: TODAY, days: range(1, TODAY), claimed: range(1, TODAY - 1) },
  // Тестовые часы службы ушли на 31-е: огонёк 31 — больше финала, вехи «Сегодня» нет (аккаунт chief01, 03.12).
  shifted: { today: 31, days: range(1, 31), claimed: [1, 2, 3, 5, 7, 10, 12, 14, 17] },
}))()

export const ladderScenario = (): string | null => {
  try {
    const v = new URLSearchParams(location.search).get('nyfire')
    return v && SCENARIOS[v] ? v : null
  } catch {
    return null
  }
}

const state = { name: '', claimed: new Set<string>(), covered: [] as number[], days: [] as number[], restores: 0, live: null as LiveItems | null }
const key = (at: number, row: Row) => at + ':' + row
const DAY = 86_400_000
const LAST = 31

function seed(name: string, plus: boolean) {
  const id = name + (plus ? '+' : '')
  if (state.name === id) return
  const sc = SCENARIOS[name]!
  state.name = id
  state.claimed = new Set(sc.claimed.flatMap((at) => [key(at, 'free'), ...(plus ? [key(at, 'plus')] : [])]))
  state.covered = sc.covered ?? []
  state.days = sc.days
  state.restores = sc.covered ? 1 : 0
}

/** Порт fireState службы (newyear/ny-streak.ts) на дни 1..31. */
function fire(today: number) {
  const lit = new Set([...state.days, ...state.covered].filter((d) => d >= 1 && d <= today))
  const back = (end: number) => {
    let n = 0
    for (let d = end; d >= 1 && lit.has(d); d--) n++
    return n
  }
  const litToday = lit.has(today)
  const end = litToday ? today : lit.has(today - 1) ? today - 1 : null
  const now = end === null ? 0 : back(end)
  let best = 0
  let run = 0
  for (let d = 1; d <= today; d++) {
    run = lit.has(d) ? run + 1 : 0
    best = Math.max(best, run)
  }
  const ahead = LAST - today
  const reach = Math.max(best, litToday ? now + ahead : end !== null ? now + ahead + 1 : ahead + 1)

  const start = end === null ? today : end - now + 1
  let prev = start - 1
  while (prev >= 1 && !lit.has(prev)) prev--
  const missed = start - 1 - Math.max(prev, 0)
  const gap = missed > 0 ? { from: start - missed, to: start - 1, missed, lost: prev >= 1 ? back(prev) : 0 } : null
  return { fire: now, litToday, best: Math.max(best, now), reach, gap }
}

/** Вещи живого календаря прода (`/rubies/rules`): имя и картинка из каталога службы, как их отдаст и новый ответ. */
export type LiveItems = Map<string, { name: string; preview: string | null }> & { cells?: { free: Reward[]; plus: Reward[] }[] }

export function liveCalendarItems(rules: { season?: { track?: { free?: Reward[]; plus?: Reward[] }[] } } | null): LiveItems {
  const out: LiveItems = new Map()
  out.cells = rules?.season?.track?.map((c) => ({ free: c.free ?? [], plus: c.plus ?? [] }))
  for (const cell of rules?.season?.track ?? [])
    for (const r of [...(cell.free ?? []), ...(cell.plus ?? [])]) if (r.kind === 'ITEM' && r.item) out.set(r.item.code, { name: r.item.name, preview: r.item.preview })
  return out
}

export function ladderStatus(plus: boolean, fresh: LiveItems | null, diamond = false): DailyStatus {
  if (fresh?.size) state.live = fresh
  const live = state.live
  const name = ladderScenario()!
  seed(name, plus)
  const today = SCENARIOS[name]!.today
  const f = fire(today)
  const reward = (d: Def): Reward => ({
    kind: 'ITEM',
    rarity: d.rarity,
    item: { code: d.code, name: d.name, slot: d.slot, rarity: d.rarity, preview: live?.get(d.code)?.preview ?? null },
    exclusive: true,
    value: d.value,
    estimated: d.estimated,
  })
  if (diamond) for (const s of name === 'now' && live?.cells ? live.cells.map((_, i) => ({ at: i + 1 })) : LADDER) for (const row of ['free', 'plus'] as const) state.claimed.add(key(s.at, row))
  const stateOf = (at: number, row: Row) => {
    if (state.claimed.has(key(at, row))) return 'claimed' as const
    const reached = diamond || f.best >= at
    if (!reached && f.reach < at) return 'missed' as const
    if (row === 'plus' && !plus) return 'locked' as const
    return reached ? ('ready' as const) : ('future' as const)
  }
  const full = name === 'now' && live?.cells?.length ? live.cells.map((c, i) => ({ at: i + 1, free: c.free, plus: c.plus })) : null
  const steps: LadderStep[] = (full ?? LADDER.map((s) => ({ at: s.at, free: s.free.map(reward), plus: s.plus.map(reward) }))).map((s) => ({
    ...s,
    freeState: stateOf(s.at, 'free'),
    plusState: stateOf(s.at, 'plus'),
  }))
  const start = Date.parse('2026-11-30T21:00:00Z')
  const dayIso = (d: number) => new Date(start + (d - 1) * DAY).toISOString()
  const gap = f.gap ? { missed: f.gap.missed, lost: f.gap.lost, from: dayIso(f.gap.from), to: dayIso(f.gap.to) } : null
  const canRestore = !!f.gap && f.gap.missed <= 2 && state.restores < 1 && !diamond
  const ladder: DailyLadder = {
    fire: f.fire,
    litToday: f.litToday,
    best: f.best,
    reach: f.reach,
    final: full ? full.length : FINAL,
    daysLeft: LAST - today + 1,
    steps,
    burn: gap && gap.lost > 0 ? gap : null,
    restore: canRestore && gap ? { ...gap, price: 199, cost: plus ? 0 : 199, fire: f.gap!.lost + f.gap!.missed + f.fire + (f.litToday ? 0 : 1) } : null,
    restoreUsed: state.restores >= 1,
    restorePrice: 199,
    diamond,
  }
  const track: DailyTrackDay[] = Array.from({ length: 31 }, (_, i) => {
    const s = steps.find((x) => x.at === i + 1)
    return s
      ? { day: i + 1, free: s.free, plus: s.plus, freeState: s.freeState, plusState: s.plusState }
      : { day: i + 1, free: [], plus: [], freeState: f.best > i ? 'claimed' : 'future', plusState: f.best > i ? 'claimed' : 'future' }
  })
  const nowMsk = Date.now() + 3 * 3_600_000
  const next = new Date((Math.floor(nowMsk / DAY) + 1) * DAY - 3 * 3_600_000)
  return {
    claimedToday: !steps.some((s) => s.freeState === 'ready'),
    streak: f.fire,
    cycleDay: ((today - 1) % 7) + 1,
    todayRubies: 0,
    todayChest: null,
    graceLeft: 0,
    shields: 0,
    shieldsMax: plus ? 2 : 1,
    shieldSaved: false,
    activeToday: f.litToday,
    plus,
    plusMultiplier: 1,
    cycle: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, rubiesMin: 0, rubiesMax: 0, chest: null })),
    track,
    season: {
      id: '24323',
      day: Math.max(1, f.fire),
      cells: 31,
      theme: 'newyear',
      endsAt: new Date('2026-12-31T21:00:00Z').toISOString(),
      nextUnlockAt: today < 31 ? next.toISOString() : next.toISOString(),
    },
    weekItem: null,
    chests: [],
    nextAt: next.toISOString(),
    ladder,
  } as DailyStatus
}

/** Как служба: забрать можно пройденную веху; PLUS без подписки — 403, повтор — 409. */
export function ladderClaim(status: DailyStatus, balance: number, target: { day: number; row: Row } | 'all' | null): DailyClaim {
  const steps = status.ladder!.steps
  const ready = steps.flatMap((s) => [
    ...(s.freeState === 'ready' ? [{ day: s.at, row: 'free' as Row }] : []),
    ...(s.plusState === 'ready' ? [{ day: s.at, row: 'plus' as Row }] : []),
  ])
  let cells = ready
  if (target && target !== 'all') {
    if (target.row === 'plus' && !status.plus) throw new Error('http 403')
    if (!ready.some((r) => r.day === target.day && r.row === target.row)) throw new Error('http 409')
    cells = [target]
  }
  const granted: GrantedReward[] = []
  for (const c of cells) {
    const s = steps.find((x) => x.at === c.day)!
    for (const r of c.row === 'free' ? s.free : s.plus) granted.push({ ...r, source: c.row, day: c.day })
    state.claimed.add(key(c.day, c.row))
  }
  const fresh = ladderStatus(!!status.plus, null, !!status.ladder?.diamond)
  keepArt(fresh, status)
  return { ...fresh, gained: 0, chestId: null, balance, granted } as DailyClaim
}

/** Вернуть огонёк: как служба, раз за сезон и пропуск до двух дней. */
export function ladderRestore(status: DailyStatus, wallet: { balance: number }): DailyStatus & { balance: number } {
  const offer = status.ladder?.restore
  if (!offer) throw new Error(status.ladder?.restoreUsed ? 'Огонёк уже восстанавливали в этом сезоне' : 'Огонёк горит, восстанавливать нечего')
  if (wallet.balance < offer.cost) throw new Error('Не хватает рубинов')
  wallet.balance -= offer.cost
  const sc = SCENARIOS[ladderScenario()!]!
  const today = sc.today
  const f = fire(today)
  for (let d = f.gap!.from; d <= f.gap!.to; d++) state.covered = [...state.covered, d]
  if (!state.days.includes(today)) state.days = [...state.days, today]
  state.restores = 1
  const fresh = ladderStatus(!!status.plus, null)
  keepArt(fresh, status)
  return { ...fresh, balance: wallet.balance }
}

/** Картинки вещей — из прошлого ответа: каталог второй раз не спрашиваем. */
function keepArt(fresh: DailyStatus, prev: DailyStatus) {
  const art = new Map<string, string | null>()
  for (const s of prev.ladder?.steps ?? []) for (const r of [...s.free, ...s.plus]) if (r.kind === 'ITEM' && r.item) art.set(r.item.code, r.item.preview)
  const fix = (list: Reward[]) => list.map((r) => (r.kind === 'ITEM' && r.item ? { ...r, item: { ...r.item, preview: art.get(r.item.code) ?? r.item.preview } } : r))
  for (const s of fresh.ladder?.steps ?? []) {
    s.free = fix(s.free)
    s.plus = fix(s.plus)
  }
  fresh.track = fresh.track?.map((d) => ({ ...d, free: fix(d.free), plus: fix(d.plus) }))
}
