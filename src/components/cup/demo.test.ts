import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { REROLL_PRICE, SWITCH_BASE, SWITCH_STEP, coinPrice, createDemo, drawOffer, least, rotationPool, seasonPool, switchPrices } from './demoCup'
import { quests } from './quests'
import { FINAL_SLOT } from './types'
import type { House, Product, PurchaseError, Quest, Snapshot, Standing } from './types'

const sumPoints = (tasks: Quest[]) => tasks.reduce((sum, task) => sum + task.points, 0)

const product = (data: Snapshot, code: string): Product => {
  const item = data.shop.find((item) => item.code === code)
  if (!item) throw new Error(`В DEV-витрине нет товара ${code}`)
  return item
}

const shards = (requestId: string) => ({ code: 'shards', price: 10, requestId })
const purchaseState = (data: Snapshot, code = 'shards') => ({
  coins: data.coins,
  points: data.points,
  week: data.week,
  left: product(data, code).left,
})

// Только локальный DEV-источник: проверки не подтверждают серверную выдачу или списание.
describe('Кубок DEV: контрольные суммы из §33', () => {
  test('дневные пороги времени: 60 / 180 / 300 минут дают суммарно 3 / 5 / 7 очков', () => {
    const time = quests()
      .filter((task) => task.group === 'daily' && task.period === 'day' && task.minutes && task.id !== 'friend')
      .sort((a, b) => a.target - b.target)
    let total = 0
    const thresholds = time.map((task) => {
      total += task.points
      return [task.target, total]
    })
    expect(thresholds).toEqual([[60, 3], [180, 5], [300, 7]])
  })

  test('восемь недельных заданий дают 30 очков', () => {
    const weekly = quests().filter((task) => task.group === 'weekly' && task.period === 'round')
    expect(weekly).toHaveLength(8)
    expect(sumPoints(weekly)).toBe(30)
  })

  test('задания лаунчера дают 17 очков за сезон и 8 за раунд', () => {
    const launcher = quests().filter((task) => task.group === 'launcher')
    expect(launcher).toHaveLength(9)
    expect(sumPoints(launcher.filter((task) => task.period === 'season'))).toBe(17)
    expect(sumPoints(launcher.filter((task) => task.period === 'round'))).toBe(8)
  })

  test('шесть месячных достижений с очками дают 45 очков', () => {
    const scored = quests().filter((task) => task.group === 'season' && task.period === 'season' && task.points > 0)
    expect(scored).toHaveLength(6)
    expect(sumPoints(scored)).toBe(45)
  })

  test('полный лимит четырёх товаров тестовой витрины без косметики стоит 280 монет', async () => {
    const { shop } = await createDemo('rich', []).read()
    expect(shop).toHaveLength(4)
    expect(shop.reduce((sum, item) => sum + item.price * item.limit, 0)).toBe(280)
  })
})

describe('Кубок DEV: распределение', () => {
  test('при нулевой численности можно назначить любой из четырёх факультетов', () => {
    expect([0, 0.25, 0.5, 0.75].map((roll) => least([0, 0, 0, 0], () => roll))).toEqual([0, 1, 2, 3])
    expect(least([5, 3, 0, 2], () => 0.99)).toBe(2)
  })

  test('при равных ненулевых минимумах выбираются только факультеты с минимумом', () => {
    expect(least([8, 2, 7, 2], () => 0)).toBe(1)
    expect(least([8, 2, 7, 2], () => 0.99)).toBe(3)
  })

  test('new: параллельные join, чтение и повторный join сохраняют первый факультет', async () => {
    let roll = 0
    const service = createDemo('new', [], () => {
      const current = roll
      roll = 0.99
      return current
    })
    const before = await service.read()
    expect(before.house).toBeNull()
    const [first, second] = await Promise.all([service.join(), service.join()])
    expect(first.house).not.toBeNull()
    expect(second.house).toBe(first.house)
    expect((await service.read()).house).toBe(first.house)
    const repeated = await service.join()
    expect(repeated.house).toBe(first.house)
    for (const standing of before.monthly) {
      expect(repeated.monthly.find((row) => row.house === standing.house)?.members)
        .toBe(standing.members + (standing.house === first.house ? 1 : 0))
    }
  })
})

describe('Кубок DEV: покупки', () => {
  test('rich: повтор успешного requestId не списывает монеты и не уменьшает остаток повторно', async () => {
    const service = createDemo('rich', [])
    const before = purchaseState(await service.read())
    expect(before.coins).toBeGreaterThan(10)
    const expected = { ...before, coins: before.coins - 10, left: before.left - 1 }
    expect(purchaseState(await service.buy(shards('shards-once')))).toEqual(expected)
    expect(purchaseState(await service.buy(shards('shards-once')))).toEqual(expected)
    expect(purchaseState(await service.read())).toEqual(expected)
  })

  test('rich: четыре покупки осколков, пятая с новым ID отклоняется без изменений', async () => {
    const service = createDemo('rich', [])
    const initial = await service.read()
    const before = purchaseState(initial)
    expect(product(initial, 'shards')).toMatchObject({ price: 10, limit: 4, left: 4 })
    for (let n = 1; n <= 4; n++) {
      const after = await service.buy(shards(`shards-${n}`))
      expect(purchaseState(after)).toEqual({ ...before, coins: before.coins - 10 * n, left: 4 - n })
    }
    await expect(service.buy(shards('shards-5'))).rejects.toBe('limit' satisfies PurchaseError)
    expect(purchaseState(await service.read())).toEqual({ ...before, coins: before.coins - 40, left: 0 })
  })

  const refusals: [scenario: string, error: PurchaseError][] = [
    ['poor', 'funds'],
    ['closed', 'closed'],
    ['wallet', 'wallet'],
  ]
  for (const [scenario, error] of refusals) {
    test(`${scenario}: покупка осколков отклоняется строкой ${error} и не меняет состояние`, async () => {
      const service = createDemo(scenario, [])
      const before = purchaseState(await service.read())
      if (scenario === 'poor') expect(before.coins).toBeLessThan(10)
      await expect(service.buy(shards(`shards-${scenario}`))).rejects.toBe(error)
      expect(purchaseState(await service.read())).toEqual(before)
    })
  }

  test('exact: ровно 10 монет хватает на покупку без изменения вклада', async () => {
    const service = createDemo('exact', [])
    const before = purchaseState(await service.read())
    expect(before.coins).toBe(10)
    const expected = { ...before, coins: 0, left: before.left - 1 }
    expect(purchaseState(await service.buy(shards('shards-exact')))).toEqual(expected)
    expect(purchaseState(await service.read())).toEqual(expected)
  })

  test('rich: переданную косметику HP26_PHOENIX можно купить только один раз', async () => {
    const cosmetic: Product = {
      code: 'HP26_PHOENIX', price: 10, limit: 1, left: 1, quantity: 1,
      cosmetic: { slot: 'PET', preview: 'phoenix.png', names: { ru: 'Феникс' }, rarity: 'COMMON' },
    }
    const { code, price } = cosmetic
    const service = createDemo('rich', [cosmetic])
    const initial = await service.read()
    expect(product(initial, code)).toMatchObject({ code, price, limit: 1, left: 1 })
    const before = purchaseState(initial, code)
    const expected = { ...before, coins: before.coins - price, left: 0 }
    expect(purchaseState(await service.buy({ code, price, requestId: 'phoenix-1' }), code)).toEqual(expected)
    await expect(service.buy({ code, price, requestId: 'phoenix-2' })).rejects.toBe('limit' satisfies PurchaseError)
    expect(purchaseState(await service.read(), code)).toEqual(expected)
  })
})

// Только локальный DEV-стенд списка: проверяем детерминированность выборки, а не серверные гарантии.
const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY']
const rotationItem = (code: string, rarity: string): Product => ({
  code, price: 20, quantity: 1, limit: 1, left: 1, rotation: true,
  cosmetic: { slot: 'HAT', preview: `${code}.png`, names: { ru: code }, rarity },
})
// 40 вещей, по 8 каждой редкости; коды намеренно не в порядке редкости.
const bigPool = (): Product[] =>
  Array.from({ length: 40 }, (_, i) => rotationItem(`ITEM_${String(i).padStart(2, '0')}`, RARITIES[(i * 3) % 5]))
const codes = (items: Product[]) => items.map((item) => item.code).sort()

const DEFAULT_SEED = 202701
const OTHER_SEED = 202702
const sharedCodes = (previous: Product[], next: Product[]) => {
  const old = new Set(previous.map((item) => item.code))
  return codes(next.filter((item) => old.has(item.code)))
}
const previousFour = (history: Product[][]) => history.slice(-4).flat()
const expectRecentOverlap = (history: Product[][], next: Product[], expected: string[] = []) => {
  for (const previous of history.slice(-4)) expect(sharedCodes(previous, next)).toEqual(expected)
}

describe('Кубок DEV: список по номеру розыгрыша', () => {
  test('одинаковые draw, previous и seed дают один и тот же список', () => {
    const pool = bigPool()
    const history: Product[][] = []
    for (let d = 0; d <= 6; d++) {
      const previous = previousFour(history)
      const first = drawOffer(pool, d, {}, new Set(), previous)
      expect(first).toEqual(drawOffer(pool, d, {}, new Set(), previous, DEFAULT_SEED))
      history.push(first)
    }
  })

  test('порядок входного пула не влияет на результат', () => {
    const pool = bigPool()
    const previous = drawOffer(pool, 1)
    expect(codes(drawOffer([...pool].reverse(), 2, {}, new Set(), previous)))
      .toEqual(codes(drawOffer(pool, 2, {}, new Set(), previous)))
  })

  test('разные seed меняют состав при тех же draw и previous', () => {
    const pool = bigPool()
    const previous = drawOffer(pool, 0)
    const sequence = (seed: number) => Array.from({ length: 10 }, (_, d) =>
      codes(drawOffer(pool, d + 1, {}, new Set(), previous, seed)))
    expect(sequence(OTHER_SEED)).not.toEqual(sequence(DEFAULT_SEED))
  })

  test('состав: не больше 8, без повторов, есть каждая редкость', () => {
    const pool = bigPool()
    for (let k = 0; k < 6; k++) {
      const items = drawOffer(pool, k)
      expect(items.length).toBeGreaterThan(0)
      expect(items.length).toBeLessThanOrEqual(8)
      expect(new Set(items.map((item) => item.code)).size).toBe(items.length)
      const rarities = new Set(items.map((item) => item.cosmetic?.rarity))
      for (const rarity of RARITIES) expect(rarities.has(rarity)).toBe(true)
    }
  })

  test('маленький пул из трёх вещей отдаётся целиком', () => {
    const pool = [rotationItem('A', 'COMMON'), rotationItem('B', 'RARE'), rotationItem('C', 'LEGENDARY')]
    const first = drawOffer(pool, 0)
    expect(codes(first)).toEqual(['A', 'B', 'C'])
    // Если новых вещей нет, предыдущие можно предложить снова.
    expect(codes(drawOffer(pool, 3, {}, new Set(), first))).toEqual(['A', 'B', 'C'])
  })

  test('createDemo: rotation-товар покупается один раз, списываются только монеты, draw не меняется', async () => {
    const service = createDemo('rich', bigPool())
    const initial = await service.read()
    const offer = initial.shop.find((item) => item.rotation)
    if (!offer) throw new Error('В DEV-витрине нет товара ротации')
    expect(initial.draw).toBe(0)
    expect(initial.rerollPrice).toBe(REROLL_PRICE)
    expect(REROLL_PRICE).toBe(5)
    expect(initial).not.toHaveProperty('rotationEnds')
    const before = purchaseState(initial, offer.code)
    expect(before.coins).toBeGreaterThanOrEqual(offer.price)
    const expected = { ...before, coins: before.coins - offer.price, left: 0 }
    const order = { code: offer.code, price: offer.price }
    const bought = await service.buy({ ...order, requestId: 'rot-1' })
    expect(purchaseState(bought, offer.code)).toEqual(expected)
    expect(bought.draw).toBe(0)
    await expect(service.buy({ ...order, requestId: 'rot-2' })).rejects.toBe('limit' satisfies PurchaseError)
    expect(purchaseState(await service.read(), offer.code)).toEqual(expected)
  })
})

// Старые квоты пула сняты; в витрине по-прежнему восемь ценовых позиций.
const BASE_RUBIES: Record<string, number> = { COMMON: 150, UNCOMMON: 350, RARE: 700, EPIC: 1400, LEGENDARY: 4200 }
const pricedItem = (code: string, rarity: string, rubies = BASE_RUBIES[rarity], left = 1): Product => ({
  code, price: coinPrice(rarity, rubies), quantity: 1, limit: 1, left, rotation: true,
  cosmetic: { slot: 'HAT', preview: `${code}.png`, names: { ru: code }, rarity, rubies },
})
// 12/12/12/7/7: запас для пяти непересекающихся витрин даже после покупки.
const WIDE: [string, number][] = [['COMMON', 12], ['UNCOMMON', 12], ['RARE', 12], ['EPIC', 7], ['LEGENDARY', 7]]
const widePool = (owned: (code: string) => boolean = () => false): Product[] =>
  WIDE.flatMap(([rarity, count]) => Array.from({ length: count }, (_, i) => {
    const code = `${rarity}_${String(i).padStart(2, '0')}`
    return pricedItem(code, rarity, BASE_RUBIES[rarity] + i * 40, owned(code) ? 0 : 1)
  }))
// Ровно пять полных витрин: на шестой должны вернуться вещи из первой, а не из четырёх последних.
const cyclePool = () => {
  const counts: Record<string, number> = { COMMON: 10, UNCOMMON: 10, RARE: 10, EPIC: 5, LEGENDARY: 5 }
  return widePool().filter((item) => Number(item.code.slice(-2)) < counts[item.cosmetic!.rarity!])
}

describe('Кубок DEV: цена в монетах', () => {
  test('одна монета за каждые начатые 40 рубинов независимо от редкости', () => {
    expect([1, 40, 41, 2000, 2400, 3200, 4200].map(n => coinPrice('EPIC', n))).toEqual([1, 1, 2, 50, 60, 80, 105])
    expect(coinPrice('LEGENDARY', 2400)).toBe(60)
  })

  test('при наличии альтернативы меняется цена, а не только код финальной вещи', () => {
    const pool = [3200, 3200, 2000].map((n, i) => pricedItem(`ITEM_${i}`, 'LEGENDARY', n))
    const previous = [{ ...pool[0], slot: FINAL_SLOT }]
    for (let d = 1; d <= 20; d++) {
      expect(drawOffer(pool, d, {}, new Set(), previous).find(p => p.slot === FINAL_SLOT)?.price).toBe(50)
    }
  })
})

function checkPrices(items: Product[]) {
  expect(items).toHaveLength(8)
  const prices = items.map(p => p.price)
  expect(prices).toEqual(items.map(p => Math.ceil(p.cosmetic!.rubies! / 40)))
  expect(prices).toEqual([...prices].sort((a, b) => a - b))
}

describe('Кубок DEV: сезонный пул и предложение', () => {
  test('сезонный пул сохраняет все 50 вещей: 12/12/12/7/7 без старых квот', () => {
    const pool = widePool()
    const season = seasonPool(pool)
    expect(Object.fromEntries(Object.entries(season).map(([rarity, list]) => [rarity, list.length])))
      .toEqual({ COMMON: 12, UNCOMMON: 12, RARE: 12, EPIC: 7, LEGENDARY: 7 })
    const all = Object.values(season).flat()
    expect(all).toHaveLength(50)
    expect(codes(all)).toEqual(codes(pool))
    for (const [rarity, list] of Object.entries(season)) {
      expect(list.every((item) => item.cosmetic?.rarity === rarity)).toBe(true)
    }
  })

  test('в полном предложении цены растут и соответствуют рубиновой стоимости', () => {
    const pool = widePool()
    const history: Product[][] = []
    for (let d = 0; d <= 10; d++) {
      const next = drawOffer(pool, d, {}, new Set(), previousFour(history))
      checkPrices(next)
      history.push(next)
    }
  })

  test('купленные вещи не попадают ни в сезонный пул, ни в предложение', () => {
    const owned = (code: string) => Number(code.slice(-2)) % 3 === 0
    const pool = widePool(owned)
    expect(pool.some((item) => item.left === 0)).toBe(true)
    expect(Object.values(seasonPool(pool)).flat().some((item) => owned(item.code))).toBe(false)
    for (let k = 0; k < 10; k++) {
      expect(drawOffer(pool, k).some((item) => owned(item.code) || item.left === 0)).toBe(false)
    }
    // Контроль: без купленных те же вещи в предложении бывают.
    const source = widePool()
    const shown = Array.from({ length: 10 }, (_, k) => drawOffer(source, k)).flat()
    expect(shown.some((item) => owned(item.code))).toBe(true)
  })

  test('100 обновлений широкого пула дают больше 20 наборов без повторов с четырьмя последними витринами', () => {
    const pool = widePool()
    const seasonCodes = new Set(codes(Object.values(seasonPool(pool)).flat()))
    const history = [drawOffer(pool, 0)]
    const distinct = new Set<string>()
    for (let d = 1; d <= 100; d++) {
      const next = drawOffer(pool, d, {}, new Set(), previousFour(history))
      expectRecentOverlap(history, next)
      expect(next).toHaveLength(8)
      expect(new Set(codes(next)).size).toBe(8)
      expect(next.every((item) => seasonCodes.has(item.code))).toBe(true)
      distinct.add(JSON.stringify(codes(next)))
      history.push(next)
    }
    expect(distinct.size).toBeGreaterThan(20)
  })

  test('тонкая редкость: единственная доступная LEGENDARY всё равно даёт 8 вещей без повторов', () => {
    const pool = widePool((code) => code.startsWith('LEGENDARY_') && code !== 'LEGENDARY_03')
    expect(seasonPool(pool).LEGENDARY.map((item) => item.code)).toEqual(['LEGENDARY_03'])
    for (let k = 0; k < 10; k++) {
      const items = drawOffer(pool, k)
      expect(items).toHaveLength(8)
      expect(new Set(items.map((item) => item.code)).size).toBe(8)
      expect(items.every((item) => item.left > 0)).toBe(true)
    }
  })

  for (const [rubies, rarity] of [[2000, 'EPIC'], [2400, 'EPIC'], [3200, 'LEGENDARY']] as const) {
    test(`финальная позиция: ${rarity} за ${rubies} рубинов стоит ${rubies / 40} монет`, () => {
      const candidate = pricedItem(`FINAL_${rubies}`, rarity, rubies)
      const below = pricedItem('BELOW_THRESHOLD', 'LEGENDARY', 1999)
      const owned = pricedItem('OWNED_FINAL', 'LEGENDARY', 8400, 0)
      const removed = pricedItem('GONE_FINAL', 'LEGENDARY', 4200)
      const base = widePool((code) => code.startsWith('LEGENDARY_'))
      const pool = [...base, below, owned, removed, candidate]
      const gone = new Set([removed.code])
      for (let d = 0; d < 10; d++) {
        const next = drawOffer(pool, d, {}, gone)
        expect(next).toHaveLength(8)
        expect(new Set(codes(next)).size).toBe(8)
        expect(codes(next)).not.toContain(owned.code)
        expect(codes(next)).not.toContain(removed.code)
        expect(next.find((item) => item.slot === FINAL_SLOT)).toMatchObject({
          code: candidate.code, price: rubies / 40, left: 1, cosmetic: { rarity, rubies },
        })
      }
      // Без допустимых вещей от 2000 возвращается родная редкость финальной позиции.
      expect(drawOffer(pool.filter((item) => item !== candidate), 0, {}, gone).find((item) => item.slot === FINAL_SLOT))
        .toMatchObject({ code: below.code, price: 50, cosmetic: { rubies: 1999 } })
    })
  }

  test('финал сначала берёт новую вещь, а при дефиците — ту, которую видели давнее всего', () => {
    const first = pricedItem('FIRST', 'EPIC', 2000)
    const older = pricedItem('OLDER', 'LEGENDARY', 2400)
    const newest = pricedItem('NEWEST', 'EPIC', 3200)
    const pool = [...widePool((code) => code.startsWith('LEGENDARY_')), first, older, newest]
    const finalWith = (history: Product[][]) => drawOffer(pool, 4, {}, new Set(), previousFour(history))
      .find((item) => item.slot === FINAL_SLOT)
    expect(finalWith([[first], [older], [first]])).toMatchObject({ code: newest.code, price: 80 })
    // FIRST видели и раньше всех, и позже OLDER: важен последний показ вещи.
    expect(finalWith([[first], [older], [first], [newest]])).toMatchObject({ code: older.code, price: 60 })
  })

  test('без дорогих вещей и LEGENDARY список полон, замена сохраняет свою цену', () => {
    const pool = widePool((code) => code.startsWith('LEGENDARY_'))
    const history: Product[][] = []
    for (let d = 0; d < 10; d++) {
      const next = drawOffer(pool, d, {}, new Set(), previousFour(history))
      expect(next).toHaveLength(8)
      expect(new Set(codes(next)).size).toBe(8)
      expect(next.some((item) => item.cosmetic?.rarity === 'LEGENDARY')).toBe(false)
      const final = next.find((item) => item.slot === FINAL_SLOT)
      expect(final?.price).toBe(Math.ceil(final!.cosmetic!.rubies! / 40))
      if (d === 0) expect(final?.cosmetic?.rarity).toBe('EPIC')
      history.push(next)
    }
  })
})

// Ветка из 8 позиций: купленная позиция (locked) держит свою вещь до конца события.
const SLOTS = ['COMMON:0', 'COMMON:1', 'UNCOMMON:0', 'UNCOMMON:1', 'RARE:0', 'RARE:1', 'EPIC:0', 'LEGENDARY:0']
const at = (items: Product[], slot: string) => items.find((item) => item.slot === slot)
const slotOf = (items: Product[], code: string) => items.filter((item) => item.code === code).map((item) => item.slot)
const thinPool = () => widePool((code) => code.startsWith('LEGENDARY_') && code !== 'LEGENDARY_03')

describe('Кубок DEV: купленные позиции ветки', () => {
  test('купленная позиция остаётся, остальные не повторяются в окне из пяти витрин', () => {
    const pool = widePool()
    const history = [drawOffer(pool, 0)]
    const kept = at(history[0]!, 'RARE:0')!
    const locked = { 'RARE:0': kept }
    // С той же историей, но без покупки, эта вещь не остаётся.
    expect(codes(drawOffer(pool, 1, {}, new Set(), previousFour(history)))).not.toContain(kept.code)
    for (let d = 1; d <= 10; d++) {
      const next = drawOffer(pool, d, locked, new Set(), previousFour(history))
      expect(at(next, 'RARE:0')).toMatchObject({ code: kept.code, locked: true, left: 0, price: kept.price, slot: 'RARE:0' })
      expectRecentOverlap(history, next, [kept.code])
      for (const slot of SLOTS.filter((s) => s !== 'RARE:0')) {
        expect(at(next, slot)!.locked).toBeFalsy()
        expect(at(next, slot)!.left).toBe(1)
      }
      history.push(next)
    }
  })

  test('купленная вещь не появляется ни в одной другой позиции', () => {
    const pool = widePool()
    const rare = at(drawOffer(pool, 0), 'RARE:0')!
    const epic = pool.find((item) => item.code === 'EPIC_00')!
    // Вещь другой редкости, закреплённая за позицией COMMON:0, сохраняет свою цену.
    const locked = { 'RARE:0': rare, 'COMMON:0': epic }
    for (let k = 0; k < 10; k++) {
      const items = drawOffer(pool, k, locked)
      expect(slotOf(items, rare.code)).toEqual(['RARE:0'])
      expect(slotOf(items, epic.code)).toEqual(['COMMON:0'])
      expect(at(items, 'COMMON:0')!.price).toBe(epic.price)
      expect(new Set(items.map((item) => item.code)).size).toBe(8)
    }
    // Контроль: без закрепления EPIC не попадает в позицию COMMON:0 при полном пуле.
    expect(at(drawOffer(pool, 0), 'COMMON:0')!.code).not.toBe(epic.code)
  })

  test('тонкая редкость: купленная LEGENDARY остаётся на своей позиции и не уходит в чужую', () => {
    const pool = thinPool()
    const legend = at(drawOffer(pool, 0), 'LEGENDARY:0')!
    expect(legend.code).toBe('LEGENDARY_03')
    for (let k = 0; k < 10; k++) {
      const items = drawOffer(pool, k, { 'LEGENDARY:0': legend })
      expect(items).toHaveLength(8)
      expect(slotOf(items, legend.code)).toEqual(['LEGENDARY:0'])
      expect(at(items, 'LEGENDARY:0')).toMatchObject({ locked: true, left: 0, price: legend.price })
    }
  })

  test('в каждом предложении все 8 ключей позиций ровно по одному разу', () => {
    const pool = widePool()
    const rare = at(drawOffer(pool, 0), 'RARE:0')!
    const final = at(drawOffer(pool, 0), FINAL_SLOT)!
    const cases: [string, Product[], Record<string, Product>, Set<string>][] = [
      ['широкий пул', pool, {}, new Set()],
      ['пул 8 вещей на редкость', bigPool(), {}, new Set()],
      ['тонкая LEGENDARY', thinPool(), {}, new Set()],
      ['нет LEGENDARY', widePool((code) => code.startsWith('LEGENDARY_')), {}, new Set()],
      ['с купленной позицией', pool, { 'RARE:0': rare }, new Set()],
      ['с купленной финальной вещью (gone)', pool, {}, new Set([final.code])],
    ]
    for (const [name, source, locked, gone] of cases) {
      for (let k = 0; k < 10; k++) {
        const slots = drawOffer(source, k, locked, gone).map((item) => item.slot)
        expect([name, slots.slice().sort()]).toEqual([name, SLOTS.slice().sort()])
      }
    }
  })

  test('createDemo: покупка rotation-товара ставит locked, повторная покупка отклоняется как limit', async () => {
    const service = createDemo('rich', bigPool())
    const initial = await service.read()
    const offer = initial.shop.filter((item) => item.rotation)
    expect(offer).toHaveLength(8)
    expect(offer.some((item) => item.locked)).toBe(false)
    const target = offer[3]!
    const bought = await service.buy({ code: target.code, price: target.price, requestId: 'lock-1' })
    expect(product(bought, target.code)).toMatchObject({ locked: true, left: 0, slot: target.slot })
    expect(bought.shop.filter((item) => item.rotation && item.locked)).toHaveLength(1)
    expect(product(bought, 'shards').locked).toBeUndefined()
    const after = purchaseState(bought, target.code)
    await expect(service.buy({ code: target.code, price: target.price, requestId: 'lock-2' }))
      .rejects.toBe('limit' satisfies PurchaseError)
    expect(purchaseState(await service.read(), target.code)).toEqual(after)
  })

  test("сценарий 'bought': ровно три закреплённые позиции COMMON:0, UNCOMMON:1, RARE:0", async () => {
    const service = createDemo('bought', widePool())
    const data = await service.read()
    const offer = data.shop.filter((item) => item.rotation)
    expect(offer).toHaveLength(8)
    const locked = offer.filter((item) => item.locked)
    expect(locked.map((item) => item.slot).sort()).toEqual(['COMMON:0', 'RARE:0', 'UNCOMMON:1'])
    expect(locked.every((item) => item.left === 0)).toBe(true)
    expect(new Set(offer.map((item) => item.code)).size).toBe(8)
    expect(offer.filter((item) => !item.locked).every((item) => item.left === 1)).toBe(true)
    // Контроль: в обычном сценарии закреплённых позиций нет.
    const plain = (await createDemo('house2', widePool()).read()).shop.filter((item) => item.rotation)
    expect(plain.some((item) => item.locked)).toBe(false)
    // Закреплённую вещь купить повторно нельзя, состояние не меняется.
    const before = purchaseState(data, locked[0]!.code)
    await expect(service.buy({ code: locked[0]!.code, price: locked[0]!.price, requestId: 'bought-1' }))
      .rejects.toBe('limit' satisfies PurchaseError)
    expect(purchaseState(await service.read(), locked[0]!.code)).toEqual(before)
  })
})

describe('Кубок DEV: gone в drawOffer', () => {
  test('gone исключает купленную вещь из всех проверяемых розыгрышей', () => {
    const pool = widePool()
    const bought = at(drawOffer(pool, 0), 'COMMON:0')!
    const gone = new Set([bought.code])
    // В том же розыгрыше без gone эта вещь есть, поэтому исключение проверяется уже на draw 0.
    expect(codes(drawOffer(pool, 0))).toContain(bought.code)
    const history: Product[][] = []
    for (let d = 0; d < 10; d++) {
      const next = drawOffer(pool, d, {}, gone, previousFour(history))
      expect(next).toHaveLength(8)
      expect(codes(next)).not.toContain(bought.code)
      history.push(next)
    }
  })
})

// Перерозыгрыш: платный новый список, закреплённые позиции остаются, купленная финальная заменяется.
const offerOf = (data: Snapshot) => data.shop.filter((item) => item.rotation)
const roll = (requestId: string, price = REROLL_PRICE) => ({ price, requestId })
const buyOf = (item: Product, requestId: string) => ({ code: item.code, price: item.price, requestId })

describe('Кубок DEV: перерозыгрыш списка', () => {
  test('rich: draw +1, 5 монет, revision +1, список равен drawOffer(draw 1), остальное не тронуто', async () => {
    const pool = widePool()
    const service = createDemo('rich', pool)
    await service.buy(shards('shards-before-roll'))
    const before = await service.read()
    expect(before.draw).toBe(0)
    expect(before.rerollPrice).toBe(5)
    const after = await service.reroll(roll('roll-1'))
    expect(after.draw).toBe(1)
    expect(after.coins).toBe(before.coins - 5)
    expect(after.revision).toBe(before.revision + 1)
    expect(after.points).toBe(before.points)
    expect(after.inventory).toEqual(before.inventory)
    const previous = offerOf(before)
    const offer = offerOf(after)
    expect(offer).toEqual(drawOffer(pool, 1, {}, new Set(), previous))
    expect(sharedCodes(previous, offer)).toEqual([])
    checkPrices(offer)
    // Товары вне ротации (в том числе частично купленные осколки) не меняются.
    expect(after.shop.filter((item) => !item.rotation)).toEqual(before.shop.filter((item) => !item.rotation))
    expect(product(after, 'shards').left).toBe(3)
    expect((await service.read())).toEqual(after)
  })

  test('createDemo хранит четыре витрины: пять не пересекаются, шестая возвращает состав первой', async () => {
    const pool = cyclePool()
    const service = createDemo('rich', pool)
    const first = offerOf(await service.read())
    expect(first).toHaveLength(8)
    const history = [first]
    for (let d = 1; d <= 5; d++) {
      const next = await service.reroll(roll(`cycle-${d}`))
      const offer = offerOf(next)
      expect(next.draw).toBe(d)
      expect(offer).toHaveLength(8)
      expect(new Set(codes(offer)).size).toBe(8)
      expectRecentOverlap(history, offer)
      history.push(offer)
    }
    expect(codes(history.slice(0, 5).flat())).toEqual(codes(pool))
    expect(codes(history[5]!)).toEqual(codes(first))
  })

  test('closed и игрок без факультета: отказ closed без изменений', async () => {
    for (const scenario of ['closed', 'new']) {
      const service = createDemo(scenario, widePool())
      const before = await service.read()
      await expect(service.reroll(roll(`roll-${scenario}`))).rejects.toBe('closed' satisfies PurchaseError)
      expect(await service.read()).toEqual(before)
    }
  })

  test('changed: чужая цена или пустой requestId отклоняются без изменений', async () => {
    const service = createDemo('rich', widePool())
    const before = await service.read()
    await expect(service.reroll(roll('roll-cheap', 4))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.reroll(roll('roll-dear', 6))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.reroll(roll(''))).rejects.toBe('changed' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
    // Контроль: верная цена и непустой id проходят.
    expect((await service.reroll(roll('roll-ok'))).draw).toBe(1)
  })

  test("funds: сценарий 'poor' (4 монеты) отклоняется без изменений", async () => {
    const service = createDemo('poor', widePool())
    const before = await service.read()
    expect(before.coins).toBeLessThan(REROLL_PRICE)
    await expect(service.reroll(roll('roll-poor'))).rejects.toBe('funds' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
  })

  test("funds: в сценарии 'exact' (10 монет) проходят два перерозыгрыша, третий отклоняется", async () => {
    const service = createDemo('exact', widePool())
    expect((await service.reroll(roll('roll-a'))).coins).toBe(5)
    const second = await service.reroll(roll('roll-b'))
    expect(second).toMatchObject({ coins: 0, draw: 2 })
    await expect(service.reroll(roll('roll-c'))).rejects.toBe('funds' satisfies PurchaseError)
    expect(await service.read()).toEqual(second)
  })

  test('повтор requestId возвращает те же данные и не списывает монеты, другая цена с тем же id — changed', async () => {
    const service = createDemo('rich', widePool())
    const before = await service.read()
    const first = await service.reroll(roll('roll-same'))
    const repeated = await service.reroll(roll('roll-same'))
    expect(repeated).toEqual(first)
    expect(repeated).toMatchObject({ draw: 1, coins: before.coins - 5, revision: before.revision + 1 })
    await expect(service.reroll(roll('roll-same', 6))).rejects.toBe('changed' satisfies PurchaseError)
    expect(await service.read()).toEqual(first)
    // Контроль: новый id списывает снова.
    expect(await service.reroll(roll('roll-next'))).toMatchObject({ draw: 2, coins: before.coins - 10 })
  })

  test("'reroll-error': первый вызов падает строкой network без изменений, повтор с тем же id списывает один раз", async () => {
    const service = createDemo('reroll-error', widePool())
    const before = await service.read()
    await expect(service.reroll(roll('roll-net'))).rejects.toBe('network' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
    const retried = await service.reroll(roll('roll-net'))
    expect(retried).toMatchObject({ draw: 1, coins: before.coins - 5 })
    expect(await service.reroll(roll('roll-net'))).toEqual(retried)
  })

  test('купленная позиция остаётся на месте после перерозыгрышей, остальные меняются', async () => {
    const pool = widePool()
    const service = createDemo('rich', pool)
    const initial = await service.read()
    const target = at(offerOf(initial), 'UNCOMMON:1')!
    const bought = await service.buy(buyOf(target, 'keep-1'))
    expect(product(bought, target.code)).toMatchObject({ locked: true, left: 0, slot: 'UNCOMMON:1' })
    const locked = { 'UNCOMMON:1': target }
    const gone = new Set([target.code])
    const history = [offerOf(bought)]
    for (let d = 1; d <= 6; d++) {
      const next = await service.reroll(roll(`keep-roll-${d}`))
      const offer = offerOf(next)
      expect(next.draw).toBe(d)
      expect(at(offer, 'UNCOMMON:1')).toMatchObject({ code: target.code, locked: true, left: 0, price: target.price })
      expect(slotOf(offer, target.code)).toEqual(['UNCOMMON:1'])
      expect(offer).toEqual(drawOffer(pool, d, locked, gone, previousFour(history)))
      expectRecentOverlap(history, offer, [target.code])
      for (const slot of SLOTS.filter((s) => s !== 'UNCOMMON:1')) {
        expect(at(offer, slot)!.locked).toBeFalsy()
        expect(at(offer, slot)!.left).toBe(1)
      }
      history.push(offer)
    }
  })

  test('финальный EPIC не закрепляется после покупки, а после перерозыгрыша можно купить другой', async () => {
    const pool = [
      ...widePool((code) => code.startsWith('LEGENDARY_')),
      ...[2000, 2400].map((rubies) => pricedItem(`FINAL_${rubies}`, 'EPIC', rubies)),
    ]
    const service = createDemo('rich', pool)
    const initial = await service.read()
    const final = at(offerOf(initial), FINAL_SLOT)!
    expect(final).toMatchObject({ left: 1, cosmetic: { rarity: 'EPIC' } })
    expect(['FINAL_2000', 'FINAL_2400']).toContain(final.code)
    // Контроль: обычная позиция после покупки закрепляется, финальная — нет.
    const rare = at(offerOf(initial), 'RARE:0')!
    const bought = await service.buy(buyOf(final, 'final-1'))
    expect(product(bought, final.code)).toMatchObject({ left: 0, slot: FINAL_SLOT })
    expect(product(bought, final.code).locked).toBeFalsy()
    expect(bought.coins).toBe(initial.coins - final.price)
    expect(product(await service.buy(buyOf(rare, 'rare-1')), rare.code).locked).toBe(true)
    await expect(service.buy(buyOf(final, 'final-again'))).rejects.toBe('limit' satisfies PurchaseError)

    const next = await service.reroll(roll('final-roll'))
    const replaced = at(offerOf(next), FINAL_SLOT)!
    expect(replaced.code).not.toBe(final.code)
    expect(replaced.code).toBe(final.code === 'FINAL_2000' ? 'FINAL_2400' : 'FINAL_2000')
    expect(replaced).toMatchObject({ left: 1, cosmetic: { rarity: 'EPIC' } })
    expect(replaced.locked).toBeFalsy()
    expect(next.shop.some((item) => item.code === final.code)).toBe(false)
    expect(at(offerOf(next), 'RARE:0')).toMatchObject({ code: rare.code, locked: true, left: 0 })

    expect([final.price, replaced.price].sort()).toEqual([50, 60])
    await expect(service.buy({ ...buyOf(replaced, 'old-price'), price: final.price })).rejects.toBe('changed')
    const again = await service.buy(buyOf(replaced, 'final-2'))
    expect(product(again, replaced.code)).toMatchObject({ left: 0 })
    expect(again.coins).toBe(next.coins - replaced.price)
  })

  test('100 обновлений после покупок: закреплённая вещь остаётся, финальная не возвращается, цены соответствуют каталогу', async () => {
    const pool = widePool()
    const service = createDemo('rich', pool)
    const initial = await service.read()
    const rare = at(offerOf(initial), 'RARE:0')!
    const final = at(offerOf(initial), FINAL_SLOT)!
    await service.buy(buyOf(rare, 'gone-1'))
    const bought = await service.buy(buyOf(final, 'gone-2'))
    const history = [offerOf(bought)]
    const locked = { 'RARE:0': rare }
    const gone = new Set([rare.code, final.code])
    for (let d = 1; d <= 100; d++) {
      const next = await service.reroll(roll(`gone-roll-${d}`))
      const offer = offerOf(next)
      expect(next.draw).toBe(d)
      expect(next.coins).toBe(bought.coins - 5 * d)
      checkPrices(offer)
      expect(new Set(codes(offer)).size).toBe(8)
      expect(at(offer, 'RARE:0')).toMatchObject({ code: rare.code, locked: true, left: 0 })
      expect(codes(offer)).not.toContain(final.code)
      expect(offer).toEqual(drawOffer(pool, d, locked, gone, previousFour(history)))
      expectRecentOverlap(history, offer, [rare.code])
      history.push(offer)
    }
  })

  test("'bought': draw 3 и три закреплённые позиции переживают перерозыгрыш", async () => {
    const pool = widePool()
    const service = createDemo('bought', pool)
    const before = await service.read()
    expect(before.draw).toBe(3)
    const kept = offerOf(before).filter((item) => item.locked)
    expect(kept.map((item) => item.slot).sort()).toEqual(['COMMON:0', 'RARE:0', 'UNCOMMON:1'])
    const next = await service.reroll(roll('bought-roll'))
    expect(next).toMatchObject({ draw: 4, coins: before.coins - 5 })
    const offer = offerOf(next)
    expect(offer).toHaveLength(8)
    for (const item of kept) expect(at(offer, item.slot!)).toMatchObject({ code: item.code, locked: true, left: 0 })
    expect(offer.filter((item) => item.locked)).toHaveLength(3)
    expect(offer.filter((item) => !item.locked).every((item) => item.left === 1)).toBe(true)
    expect(new Set(offer.map((item) => item.code)).size).toBe(8)
    const locked = Object.fromEntries(kept.map((item) => [item.slot!, item]))
    expect(offer).toEqual(drawOffer(pool, 4, locked, new Set(kept.map((item) => item.code)), offerOf(before)))
    expect(sharedCodes(offerOf(before), offer)).toEqual(codes(kept))
  })
})

// Каталог и список купленного подменены целиком: живая сеть не используется.
type CatalogItem = { id: string; name: string; slot: string; preview: string; access: string; priceRubies: number; rarity: string }
let catalogItems: CatalogItem[] = []
let ownedIds: string[] = []
let catalogFails = false
const requested: string[] = []
mock.module('../../lib/api', () => ({
  api: async (path: string) => {
    requested.push(path)
    if (path.startsWith('/cosmetics/catalog')) {
      if (catalogFails) throw new Error('offline')
      return { items: catalogItems }
    }
    if (path === '/cosmetics/owned') return { items: ownedIds }
    throw new Error(`unexpected request ${path}`)
  },
}))
const catalogEntry = (i: number): CatalogItem => ({
  id: `ITEM_${String(i).padStart(2, '0')}`, name: `Item ${i}`, slot: 'HAT', preview: `item-${i}.png`,
  access: 'PURCHASE', priceRubies: 50, rarity: RARITIES[(i * 3) % 5],
})
const bigCatalog = () => Array.from({ length: 40 }, (_, i) => catalogEntry(i))
const orderedCodes = (items: Product[]) => items.map((item) => item.code)

describe('Кубок DEV: пул ротации из каталога', () => {
  const draw = 2
  beforeEach(() => {
    catalogItems = bigCatalog()
    ownedIds = []
    catalogFails = false
    requested.length = 0
  })

  test('каталог недоступен: пул пустой, исключения нет', async () => {
    catalogFails = true
    await expect(rotationPool('ru')).resolves.toEqual([])
    expect(requested.some((path) => path.startsWith('/cosmetics/catalog?lang=ru'))).toBe(true)
  })

  test('контроль: при доступном каталоге пул непустой', async () => {
    const pool = await rotationPool('ru')
    expect(pool).toHaveLength(40)
    expect(pool.every((item) => item.rotation && item.limit === 1)).toBe(true)
  })

  test('купленная вещь остаётся в пуле с left 0, остальные с left 1', async () => {
    ownedIds = ['ITEM_03']
    const pool = await rotationPool('ru')
    expect(pool).toHaveLength(40)
    expect(pool.find((item) => item.code === 'ITEM_03')?.left).toBe(0)
    expect(pool.filter((item) => item.code !== 'ITEM_03').every((item) => item.left === 1)).toBe(true)
  })

  test('цена в монетах следует за рубиновой, рубины сохраняются в косметике', async () => {
    catalogItems = [
      { ...catalogEntry(0), id: 'A', rarity: 'EPIC', priceRubies: 2800 },
      { ...catalogEntry(1), id: 'B', rarity: 'LEGENDARY', priceRubies: 8400 },
      { ...catalogEntry(2), id: 'C', rarity: 'COMMON', priceRubies: 150 },
    ]
    const pool = await rotationPool('ru')
    expect(pool.map((item) => [item.code, item.price, item.cosmetic?.rubies])).toEqual([
      ['A', 70, 2800], ['B', 210, 8400], ['C', 4, 150],
    ])
  })

  test('MYTHIC, неизвестная редкость и HP26_ в пул не попадают', async () => {
    catalogItems = [
      { ...catalogEntry(0), id: 'M', rarity: 'MYTHIC' },
      { ...catalogEntry(1), id: 'X', rarity: 'WEIRD' },
      { ...catalogEntry(2), id: 'HP26_WAND', rarity: 'RARE' },
      { ...catalogEntry(3), id: 'OK', rarity: 'RARE' },
    ]
    expect(orderedCodes(await rotationPool('ru'))).toEqual(['OK'])
  })

  test('купленные вещи уходят из предложения, а без покупки они в нём были', async () => {
    const before = drawOffer(await rotationPool('ru'), draw)
    ownedIds = orderedCodes(before).slice(0, 3)
    const after = drawOffer(await rotationPool('ru'), draw)
    expect(after.some((item) => ownedIds.includes(item.code))).toBe(false)
    expect(after).toHaveLength(8)
    const prices = after.map((item) => item.price)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  test('house2: вещь предложения покупается и получает left 0; купленная ранее в витрину не попадает', async () => {
    const pool = await rotationPool('ru')
    const service = createDemo('house2', pool)
    const initial = await service.read()
    const offer = initial.shop.filter((item) => item.rotation)
    expect(offer.length).toBeGreaterThan(1)
    const [first, second] = offer
    const bought = await service.buy({ code: first.code, price: first.price, requestId: 'house2-rot-1' })
    expect(product(bought, first.code).left).toBe(0)
    expect(bought.coins).toBe(initial.coins - first.price)

    ownedIds = [second.code]
    const owned = createDemo('house2', await rotationPool('ru'))
    const shown = await owned.read()
    expect(shown.shop.some((item) => item.code === second.code)).toBe(false)
    expect(shown.shop.filter((item) => item.rotation)).toHaveLength(8)
    await expect(owned.buy({ code: second.code, price: second.price, requestId: 'house2-rot-2' }))
      .rejects.toBe('changed' satisfies PurchaseError)
  })
})

test('lost response: one delivery, confirmed receipt and unchanged contribution', async () => {
  const service = createDemo('disconnect', [])
  const before = await service.read()
  const order = shards('lost')
  await expect(service.buy(order)).rejects.toBe('network')
  const after = await service.receipt(order.requestId)
  expect(after?.inventory.shards).toBe(25)
  expect(after?.coins).toBe(before.coins - 10)
  expect(after?.points).toBe(before.points)
  expect(await service.receipt('unknown')).toBeNull()
  await service.buy({code:'rare',price:45,requestId:'second'})
  expect((await service.buy(order)).inventory).toEqual({shards:25,rare:1})
})

// Платная смена факультета в DEV-стенде: рубины списывает внешний spend, монеты и очки не трогаются.
// Цены стенда по факультетам: 149 + 100 × число факультетов с меньшим числом участников ([652, 640, 618, 631]).
const PRICES = [449, 349, 149, 249]
const swap = (house: House, requestId: string, price = PRICES[house]) => ({ house, price, requestId })
const members = (data: Snapshot, house: number) => ({
  weekly: data.weekly.find((row) => row.house === house)!.members,
  monthly: data.monthly.find((row) => row.house === house)!.members,
})
const housePoints = (data: Snapshot) => ({
  weekly: data.weekly.map((row) => row.points),
  monthly: data.monthly.map((row) => row.points),
})

const standing = (house: House, count: number): Standing => ({ house, members: count, active: 0, points: 0, distribution: [] })

describe('Кубок DEV: платная смена факультета', () => {
  test('цена входа растёт с числом участников: самый малочисленный факультет самый дешёвый', async () => {
    const { monthly, switchPrices: prices } = await createDemo('rich', []).read()
    expect(monthly.map((row) => row.members)).toEqual([652, 640, 618, 631])
    expect(prices).toEqual(PRICES)
    expect(prices).toEqual(switchPrices(monthly))
    const byMembers = [...monthly].sort((a, b) => a.members - b.members).map((row) => prices[row.house])
    expect(byMembers).toEqual([...byMembers].sort((a, b) => a - b))
    expect(new Set(byMembers).size).toBe(4)
    expect(byMembers[0]).toBe(SWITCH_BASE)
    for (let i = 1; i < byMembers.length; i++) expect(byMembers[i] - byMembers[i - 1]).toBe(SWITCH_STEP)
    expect(prices.indexOf(Math.min(...prices))).toBe(2)
    // Контроль: при равной численности цена общая, шаг считается только по строго меньшим.
    expect(switchPrices([standing(0, 5), standing(1, 5), standing(2, 9), standing(3, 1)]))
      .toEqual([SWITCH_BASE + SWITCH_STEP, SWITCH_BASE + SWITCH_STEP, SWITCH_BASE + 3 * SWITCH_STEP, SWITCH_BASE])
  })

  test('после смены цены пересчитаны по новой численности, а не остались прежними', async () => {
    const service = createDemo('rich', [])
    const before = await service.read()
    const after = await service.switchHouse(swap(2, 'switch-recalc'))
    expect(after.monthly.map((row) => row.members)).toEqual([652, 639, 619, 631])
    expect(after.switchPrices).toEqual(switchPrices(after.monthly))
    expect(after.switchPrices).toEqual(PRICES)
    expect(await service.read()).toEqual(after)
    // Контроль: прежняя численность и новая дают разные наборы участников, а функция цен следует за ними.
    expect(switchPrices(before.monthly)).toEqual(PRICES)
    const crossed = before.monthly.map((row) => row.house === 2 ? { ...row, members: 641 } : row)
    expect(switchPrices(crossed)).not.toEqual(PRICES)
  })

  test('rich: успех меняет факультет, перемещает участника и списывает рубины один раз', async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('rich', [], Math.random, spend)
    const before = await service.read()
    expect(before).toMatchObject({ house: 1, switched: false, switchPrices: PRICES })
    const price = before.switchPrices[3]
    expect(price).toBe(249)
    const after = await service.switchHouse(swap(3, 'switch-1', price))
    expect(after).toMatchObject({ house: 3, switched: true, revision: before.revision + 1, coins: before.coins, points: before.points })
    expect(spend).toHaveBeenCalledTimes(1)
    expect(spend).toHaveBeenCalledWith(price)
    expect(after.switchPrices).toEqual(switchPrices(after.monthly))
    expect(members(after, 1)).toEqual({ weekly: members(before, 1).weekly - 1, monthly: members(before, 1).monthly - 1 })
    expect(members(after, 3)).toEqual({ weekly: members(before, 3).weekly + 1, monthly: members(before, 3).monthly + 1 })
    for (const house of [0, 2]) expect(members(after, house)).toEqual(members(before, house))
    expect(housePoints(after)).toEqual(housePoints(before))
    expect(after.ranking.find((row) => row.me)?.house).toBe(3)
    // Контроль: остальные строки рейтинга не тронуты.
    expect(after.ranking.filter((row) => !row.me)).toEqual(before.ranking.filter((row) => !row.me))
    expect(await service.read()).toEqual(after)
  })

  test('повторная смена с новым requestId отклоняется строкой limit без изменений и списания', async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('rich', [], Math.random, spend)
    const first = await service.switchHouse(swap(2, 'switch-a'))
    await expect(service.switchHouse(swap(0, 'switch-b'))).rejects.toBe('limit' satisfies PurchaseError)
    expect(await service.read()).toEqual(first)
    expect(spend).toHaveBeenCalledTimes(1)
  })

  test("switched: смена уже использована, сразу limit", async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('switched', [], Math.random, spend)
    const before = await service.read()
    expect(before.switched).toBe(true)
    await expect(service.switchHouse(swap(2, 'switch-used'))).rejects.toBe('limit' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
    expect(spend).not.toHaveBeenCalled()
  })

  test('funds: spend вернул false, состояние не меняется, spend вызван; контроль: с true проходит', async () => {
    const spend = mock((_rubies: number) => false)
    const service = createDemo('rich', [], Math.random, spend)
    const before = await service.read()
    await expect(service.switchHouse(swap(3, 'switch-poor'))).rejects.toBe('funds' satisfies PurchaseError)
    expect(spend).toHaveBeenCalledTimes(1)
    expect(spend).toHaveBeenCalledWith(PRICES[3])
    expect(await service.read()).toEqual(before)
    expect((await service.read()).switched).toBe(false)
    // Контроль: тот же requestId не запомнен после отказа, с достаточным кошельком смена проходит.
    const rich = createDemo('rich', [], Math.random, () => true)
    expect(await rich.switchHouse(swap(3, 'switch-poor'))).toMatchObject({ house: 3, switched: true })
  })

  test("funds: сценарий 'poor-rubies' отклоняется без изменений даже при щедром spend", async () => {
    const service = createDemo('poor-rubies', [], Math.random, () => true)
    const before = await service.read()
    await expect(service.switchHouse(swap(3, 'switch-pr'))).rejects.toBe('funds' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
  })

  test('changed: тот же факультет, чужая цена, неизвестный факультет и пустой requestId — без изменений и списания', async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('rich', [], Math.random, spend)
    const before = await service.read()
    expect(before.house).toBe(1)
    await expect(service.switchHouse(swap(1, 'same'))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.switchHouse(swap(3, 'cheap', PRICES[3] - 1))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.switchHouse(swap(3, 'dear', PRICES[3] + 1))).rejects.toBe('changed' satisfies PurchaseError)
    // Цена другого факультета тоже чужая: у дома 3 она 249, а не 149.
    await expect(service.switchHouse(swap(3, 'other', PRICES[2]))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.switchHouse(swap(4 as House, 'unknown', PRICES[0]))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.switchHouse(swap(3, ''))).rejects.toBe('changed' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
    expect(spend).not.toHaveBeenCalled()
    // Контроль: верные данные проходят.
    expect((await service.switchHouse(swap(3, 'ok'))).house).toBe(3)
  })

  test("closed: без факультета ('new') и в завершённом сезоне ('final') отказ closed без изменений", async () => {
    for (const scenario of ['new', 'final']) {
      const spend = mock((_rubies: number) => true)
      const service = createDemo(scenario, [], Math.random, spend)
      const before = await service.read()
      await expect(service.switchHouse(swap(2, `switch-${scenario}`))).rejects.toBe('closed' satisfies PurchaseError)
      expect(await service.read()).toEqual(before)
      expect(spend).not.toHaveBeenCalled()
    }
    // Контроль: у игрока с факультетом в открытом сезоне смена возможна.
    expect((await createDemo('rich', []).switchHouse(swap(2, 'switch-open'))).house).toBe(2)
  })

  test('повтор успешного requestId возвращает те же данные и не списывает рубины повторно', async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('rich', [], Math.random, spend)
    const before = await service.read()
    const first = await service.switchHouse(swap(3, 'switch-same'))
    const repeated = await service.switchHouse(swap(3, 'switch-same'))
    expect(repeated).toEqual(first)
    expect(repeated.revision).toBe(before.revision + 1)
    expect(spend).toHaveBeenCalledTimes(1)
    // Тот же id с другим факультетом или ценой — changed, состояние прежнее.
    await expect(service.switchHouse(swap(2, 'switch-same'))).rejects.toBe('changed' satisfies PurchaseError)
    await expect(service.switchHouse(swap(3, 'switch-same', 1))).rejects.toBe('changed' satisfies PurchaseError)
    expect(await service.read()).toEqual(first)
    expect(spend).toHaveBeenCalledTimes(1)
  })

  test("'switch-error': первый вызов падает строкой network без изменений, повтор с тем же id проходит один раз", async () => {
    const spend = mock((_rubies: number) => true)
    const service = createDemo('switch-error', [], Math.random, spend)
    const before = await service.read()
    await expect(service.switchHouse(swap(3, 'switch-net'))).rejects.toBe('network' satisfies PurchaseError)
    expect(await service.read()).toEqual(before)
    expect(spend).not.toHaveBeenCalled()
    const retried = await service.switchHouse(swap(3, 'switch-net'))
    expect(retried).toMatchObject({ house: 3, switched: true, revision: before.revision + 1 })
    expect(await service.switchHouse(swap(3, 'switch-net'))).toEqual(retried)
    expect(spend).toHaveBeenCalledTimes(1)
  })
})

test('Баланс Кубка: бонус не даёт очков, бесплатное обновление нельзя использовать дважды', async () => {
  const service = createDemo('balance', widePool())
  expect(await createDemo('regular', widePool()).read()).toMatchObject({ points: 279, coins: 459 })
  expect(await service.read()).toMatchObject({ points: 311, coins: 551, rerollPrice: 0 })
  const first = await service.reroll(roll('free', 0))
  expect(first).toMatchObject({ coins: 551, draw: 1, rerollPrice: 5 })
  expect(await service.reroll(roll('free', 0))).toEqual(first)
  await expect(service.reroll(roll('again', 0))).rejects.toBe('changed')
  expect(await service.reroll(roll('paid'))).toMatchObject({ points: 311, coins: 546, draw: 2 })
})

test('24 дня: полный выкуп за 530 без расхода рейтинга', async () => {
  const service = createDemo('balance', widePool())
  const initial = await service.read()
  let count = 0
  for (const {code, price, left} of initial.shop) {
    for (let i = 0; i < left; i++) await service.buy({code, price, requestId:`order-${++count}`})
  }
  expect(count).toBe(18)
  expect(await service.read()).toMatchObject({points:311, coins:21})
})
