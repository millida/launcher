import { describe, expect, test } from 'bun:test'
import { createDemo } from './demoCup'
import { createDemoServer, toWire } from './demoServer'
import { CUP_PATHS, cupError, createRemote, parseSnapshot, readFailure, serviceCode, type Call } from './remote'
import { FINAL_SLOT } from './types'
import type { Product, PurchaseError } from './types'

// Только локальный DEV-источник за HTTP-контрактом: живая сеть и реальные аккаунты не используются.
const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY']
// Превью по пути своего источника: удалённый разбор принимает только https или путь от корня.
const rotationItem = (code: string, rarity: string): Product => ({
  code, price: 20, quantity: 1, limit: 1, left: 1, rotation: true,
  cosmetic: { slot: 'HAT', preview: `/img/${code}.png`, names: { ru: code }, rarity, rubies: 150 },
})
const pool = (): Product[] =>
  Array.from({ length: 40 }, (_, i) => rotationItem(`ITEM_${String(i).padStart(2, '0')}`, RARITIES[(i * 3) % 5]))

const remoteOf = (scenario: string) => createRemote(createDemoServer(createDemo(scenario, pool())))
// Записи идут в сезон последнего прочитанного состояния: до первого read любая запись — changed.
const readyRemote = async (scenario: string) => { const service = remoteOf(scenario); await service.read(); return service }
const SEASON_ID = 'hp26-2027-01'
const shards = (requestId: string, price = 10) => ({ code: 'shards', price, requestId })

type Wire = Record<string, any>
const wireOf = async (scenario = 'rich'): Promise<Wire> => structuredClone(toWire(await createDemo(scenario, pool()).read())) as Wire
const rejection = async (run: Promise<unknown>): Promise<unknown> => { try { await run } catch (error) { return error } return undefined }

describe('Кубок: удалённый клиент поверх демо-сервера', () => {
  test('круг: read через createRemote равен read демо-сервиса, время в мс, сезон на месте', async () => {
    const remote = await remoteOf('house1').read()
    const direct = await createDemo('house1', pool()).read()
    expect(remote).toEqual(direct)
    expect(typeof remote.now).toBe('number')
    expect(remote.season.rounds[0].start).toBe(direct.season.rounds[0].start)
    expect(remote.season.month).toBe('2027-01')
    expect(remote.season.rounds.length).toBeGreaterThan(0)
    expect(remote.shop.some((item) => item.rotation)).toBe(true)
    // Контроль: на проводе время строкой ISO, а не числом.
    expect(typeof (toWire(direct) as Wire).now).toBe('string')
  })

  test('buy: успех снижает монеты и выдаёт товар, повтор того же ключа не списывает повторно', async () => {
    const service = await readyRemote('rich')
    const before = await service.read()
    const after = await service.buy(shards('buy-ok'))
    expect(after.coins).toBe(before.coins - 10)
    expect(after.inventory.shards).toBe(25)
    expect((await service.buy(shards('buy-ok'))).coins).toBe(before.coins - 10)
  })

  const refusals: [string, string, PurchaseError][] = [
    ['poor', 'не хватает монет', 'funds'],
    ['guest', 'нет факультета', 'closed'],
    ['closed', 'кубок закрыт', 'closed'],
    ['wallet', 'кошелёк недоступен для shards', 'wallet'],
  ]
  for (const [scenario, why, error] of refusals) {
    test(`buy: ${scenario} (${why}) -> ${error}, состояние не меняется`, async () => {
      const service = await readyRemote(scenario)
      const before = await service.read()
      expect(await rejection(service.buy(shards(`buy-${scenario}`)))).toBe(error)
      expect(await service.read()).toEqual(before)
    })
  }

  test('buy: лимит (пятая покупка) -> limit, неверная цена -> changed', async () => {
    const service = await readyRemote('rich')
    for (let n = 1; n <= 4; n++) await service.buy(shards(`lim-${n}`))
    const full = await service.read()
    expect(await rejection(service.buy(shards('lim-5')))).toBe('limit')
    expect(await service.read()).toEqual(full)
    const fresh = await readyRemote('rich')
    expect(await rejection(fresh.buy(shards('wrong-price', 9)))).toBe('changed')
    // Контроль: верная цена проходит.
    expect((await fresh.buy(shards('right-price'))).inventory.shards).toBe(25)
  })

  test('reroll: успех списывает цену и меняет draw; чужая цена -> changed', async () => {
    const service = await readyRemote('rich')
    const before = await service.read()
    expect(await rejection(service.reroll({ price: before.rerollPrice + 1, requestId: 'roll-bad' }))).toBe('changed')
    expect(await service.read()).toEqual(before)
    const after = await service.reroll({ price: before.rerollPrice, requestId: 'roll-ok' })
    expect(after.draw).toBe(before.draw + 1)
    expect(after.coins).toBe(before.coins - before.rerollPrice)
  })

  test('switchHouse: успех, затем limit на второй смене, changed на чужой цене', async () => {
    const service = await readyRemote('rich')
    const before = await service.read()
    expect(before.house).toBe(1)
    expect(await rejection(service.switchHouse({ house: 3, price: before.switchPrices[3] + 1, requestId: 'sw-bad' }))).toBe('changed')
    expect(await service.read()).toEqual(before)
    const after = await service.switchHouse({ house: 3, price: before.switchPrices[3], requestId: 'sw-1' })
    expect(after).toMatchObject({ house: 3, switched: true })
    expect(await rejection(service.switchHouse({ house: 2, price: after.switchPrices[2], requestId: 'sw-2' }))).toBe('limit')
    expect(await service.read()).toEqual(after)
  })

  test("disconnect: buy -> network, receipt того же ключа возвращает состояние с покупкой, неизвестный ключ -> null", async () => {
    const service = await readyRemote('disconnect')
    const before = await service.read()
    expect(await rejection(service.buy(shards('lost')))).toBe('network')
    const settled = await service.receipt('lost')
    expect(settled?.inventory.shards).toBe(25)
    expect(settled?.coins).toBe(before.coins - 10)
    expect(await service.receipt('never-sent')).toBeNull()
  })

  test('запись до первого read — changed, запрос не уходит; после read уходит', async () => {
    const inner = createDemoServer(createDemo('rich', pool()))
    const paths: string[] = []
    const service = createRemote((path, init) => { paths.push(path); return inner(path, init) })
    expect(await rejection(service.buy(shards('early')))).toBe('changed')
    expect(await rejection(service.reroll({ price: 5, requestId: 'early-roll' }))).toBe('changed')
    expect(await rejection(service.receipt('early'))).toBe('changed')
    expect(paths).toEqual([])
    await service.read()
    await service.buy(shards('late'))
    expect(paths).toEqual([CUP_PATHS.state, CUP_PATHS.buy(SEASON_ID)])
  })

  test('запись в чужой сезон отклоняется сервисом как closed', async () => {
    const server = createDemoServer(createDemo('rich', pool()))
    const body = JSON.stringify({ code: 'shards', expect: 10, idempotencyKey: 'other-season' })
    const error = await rejection(server(CUP_PATHS.buy('hp26-2027-02'), { method: 'POST', body }))
    expect(serviceCode(error)).toBe('SEASON_OVER')
    expect(cupError(error)).toBe('closed')
    // Контроль: свой сезон принимается.
    await expect(server(CUP_PATHS.buy(SEASON_ID), { method: 'POST', body })).resolves.toBeDefined()
  })

  test('неразобранный ответ на POST — network, а не частичное состояние', async () => {
    const valid = await wireOf()
    const call: Call = async (path) => (path === CUP_PATHS.state ? valid : { coins: 1 })
    const service = createRemote(call)
    await service.read()
    expect(await rejection(service.buy(shards('bad-answer')))).toBe('network')
    // receipt: сбой без кода сервиса не превращается в null, а становится строкой 'network'.
    const broken: Call = async (path) => { if (path === CUP_PATHS.state) return valid; throw new Error('http 500: boom') }
    const other = createRemote(broken)
    await other.read()
    await expect(other.receipt('x')).rejects.toBe('network')
  })
})

describe('Кубок: квитанция на руками собранном Call', () => {
  const readyWith = async (failure: unknown) => {
    const valid = await wireOf()
    const service = createRemote(async (path) => { if (path === CUP_PATHS.state) return valid; throw failure })
    await service.read()
    return service
  }

  test("голый 'http 404' без кода — не доказательство, что операции не было: network", async () => {
    const service = await readyWith(new Error('http 404'))
    expect(await rejection(service.receipt('k'))).toBe('network')
  })

  test('http 404 с RECEIPT_NOT_FOUND — единственный путь к null', async () => {
    const service = await readyWith(new Error('http 404: нет [RECEIPT_NOT_FOUND]'))
    expect(await service.receipt('k')).toBeNull()
    // Контроль: тот же 404 с другим кодом null не даёт.
    const other = await readyWith(new Error('http 404: нет [SOMETHING_ELSE]'))
    expect(await rejection(other.receipt('k'))).toBe('network')
  })

  test('http 409 с LIMIT_REACHED — квитанция повторяет окончательный отказ: limit', async () => {
    const service = await readyWith(new Error('http 409: x [LIMIT_REACHED]'))
    expect(await rejection(service.receipt('k'))).toBe('limit')
  })

  test('квитанция с неразобранным телом — network, а не частичное состояние', async () => {
    const valid = await wireOf()
    const service = createRemote(async (path) => (path === CUP_PATHS.state ? valid : { coins: 1 }))
    await service.read()
    expect(await rejection(service.receipt('k'))).toBe('network')
  })

  test('квитанция идёт в сезон, куда ушёл POST, а не в сезон более позднего чтения', async () => {
    const seasonA = await wireOf()
    const seasonB = structuredClone(seasonA)
    seasonA.season.id = 'A'
    seasonB.season.id = 'B'
    const paths: string[] = []
    let reads = 0
    const call: Call = async (path, init) => {
      paths.push(path)
      if (path === CUP_PATHS.state) return ++reads === 1 ? seasonA : seasonB
      if (init?.method === 'POST') throw new TypeError('Load failed')
      return seasonB // ответ квитанции читается как состояние: текущий сезон остаётся B
    }
    const service = createRemote(call)
    await service.read()
    expect(await rejection(service.buy(shards('pinned')))).toBe('network')
    await service.read() // теперь «текущий» сезон — B
    paths.length = 0
    await service.receipt('pinned')
    expect(paths).toEqual([CUP_PATHS.receipt('A', 'pinned')])
    // Контроль: ключ, которого не отправляли, идёт в сезон последнего чтения.
    paths.length = 0
    await service.receipt('unsent')
    expect(paths).toEqual([CUP_PATHS.receipt('B', 'unsent')])
  })
})

describe('Кубок: тело и путь запроса', () => {
  test('buy шлёт POST на CUP_PATHS.buy(сезон) с {code, expect, idempotencyKey}, ключ доходит до пути квитанции в кодировке', async () => {
    const inner = createDemoServer(createDemo('disconnect', pool()))
    const seen: { path: string; method?: string; body?: unknown }[] = []
    const call: Call = (path, init) => {
      seen.push({ path, method: init?.method, body: init?.body === undefined ? undefined : JSON.parse(init.body) })
      return inner(path, init)
    }
    const service = createRemote(call)
    const key = 'lost key/1?x=й'
    await service.read()
    seen.length = 0
    expect(await rejection(service.buy({ code: 'shards', price: 10, requestId: key }))).toBe('network')
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual({ path: CUP_PATHS.buy(SEASON_ID), method: 'POST', body: { code: 'shards', expect: 10, idempotencyKey: key } })
    expect(await service.receipt(key)).not.toBeNull()
    expect(seen[1].path).toBe(CUP_PATHS.receipt(SEASON_ID, key))
    // Ключ в пути закодирован целиком: ни слэша, ни пробела, ни вопроса внутри последнего сегмента.
    expect(seen[1].path.endsWith('/receipts/' + encodeURIComponent(key))).toBe(true)
    expect(seen[1].path.split('/receipts/')[1]).not.toMatch(/[/ ?]/)
    expect(seen[1].method).toBe('GET')
    expect(seen[1].body).toBeUndefined()
  })

  test('reroll и switch шлют expect и ключ; join шлёт только свежий ключ', async () => {
    const inner = createDemoServer(createDemo('guest', pool()))
    const sent: { path: string; body: Wire }[] = []
    const call: Call = (path, init) => {
      if (init?.body) sent.push({ path, body: JSON.parse(init.body) })
      return inner(path, init)
    }
    const service = createRemote(call)
    await service.read()
    await service.join()
    await service.join()
    expect(sent.map((s) => s.path)).toEqual([CUP_PATHS.join(SEASON_ID), CUP_PATHS.join(SEASON_ID)])
    expect(Object.keys(sent[0].body)).toEqual(['idempotencyKey'])
    expect(sent[0].body.idempotencyKey).not.toBe(sent[1].body.idempotencyKey)
    const rich = createRemote((path, init) => {
      if (init?.body) sent.push({ path, body: JSON.parse(init.body) })
      return createDemoServer(createDemo('rich', pool()))(path, init)
    })
    await rich.read()
    sent.length = 0
    await rejection(rich.reroll({ price: 5, requestId: 'r1' }))
    await rejection(rich.switchHouse({ house: 3, price: 249, requestId: 's1' }))
    expect(sent).toEqual([
      { path: CUP_PATHS.reroll(SEASON_ID), body: { expect: 5, idempotencyKey: 'r1' } },
      { path: CUP_PATHS.switch(SEASON_ID), body: { house: 3, expect: 249, idempotencyKey: 's1' } },
    ])
  })
})

describe('Кубок: parseSnapshot', () => {
  const rejects: [string, (wire: Wire) => void][] = [
    ['факультет 5', (w) => { w.house = 5 }],
    ['нет season', (w) => { delete w.season }],
    ['раунд 0', (w) => { w.round = 0 }],
    ['раунд больше числа раундов', (w) => { w.round = w.season.rounds.length + 1 }],
    ['рейтинг из 101 строки', (w) => { w.ranking = Array.from({ length: 101 }, (_, i) => ({ nick: `P${i}`, house: 0, place: i + 1, points: 1 })) }],
    ['ник с управляющим символом', (w) => { w.ranking[0].nick = 'bad\u0007nick' }],
    ['ник с U+202E', (w) => { w.ranking[0].nick = 'abc‮def' }],
    ['превью javascript:', (w) => { w.shop.find((p: Wire) => p.cosmetic).cosmetic.preview = 'javascript:alert(1)' }],
    ['превью http://', (w) => { w.shop.find((p: Wire) => p.cosmetic).cosmetic.preview = 'http://x/a.png' }],
    ['отрицательные монеты', (w) => { w.coins = -1 }],
    ['дробные очки', (w) => { w.points = 1.5 }],
    ['weekly с повтором факультета', (w) => { w.weekly[1].house = w.weekly[0].house }],
    ['две строки рейтинга с me', (w) => { w.ranking[0].me = true; w.ranking[1].me = true }],
    ['закреплённая финальная позиция', (w) => { w.shop.find((p: Wire) => p.slot === FINAL_SLOT).locked = true }],
    ['время не ISO', (w) => { w.now = 'вчера около трёх' }],
  ]

  test('контроль: нетронутая проводная форма разбирается и равна исходному состоянию', async () => {
    const direct = await createDemo('rich', pool()).read()
    expect(parseSnapshot(await wireOf())).toEqual(direct)
    // Контроль для поломок: нужные поля в фикстуре есть.
    const wire = await wireOf()
    expect(wire.ranking.filter((p: Wire) => p.me)).toHaveLength(1)
    expect(wire.shop.some((p: Wire) => p.slot === FINAL_SLOT && !p.locked)).toBe(true)
    expect(wire.shop.some((p: Wire) => p.cosmetic)).toBe(true)
  })

  for (const [name, break_] of rejects) {
    test(`отклоняет: ${name}`, async () => {
      const wire = await wireOf()
      break_(wire)
      expect(() => parseSnapshot(wire)).toThrow()
    })
  }

  test('задание с неизвестной группой отбрасывается, остальные остаются', async () => {
    const wire = await wireOf()
    const count = wire.tasks.length
    wire.tasks.push({ ...wire.tasks[0], id: 'mystery', group: 'mystery' })
    const parsed = parseSnapshot(wire)
    expect(parsed.tasks).toHaveLength(count)
    expect(parsed.tasks.some((task) => task.id === 'mystery')).toBe(false)
  })

  test('не объект и пустой ответ не разбираются', () => {
    for (const raw of [null, undefined, 'state', 7, []]) expect(() => parseSnapshot(raw)).toThrow()
  })
})

describe('Кубок: коды сервиса', () => {
  test('serviceCode читает .code и хвост [CODE] сообщения', () => {
    expect(serviceCode({ code: 'LIMIT_REACHED' })).toBe('LIMIT_REACHED')
    expect(serviceCode(new Error('http 409: text [LIMIT_REACHED]'))).toBe('LIMIT_REACHED')
    expect(serviceCode('http 409: text [SWITCH_USED]  ')).toBe('SWITCH_USED')
    // Контроль: код не в хвосте, слишком короткий или ошибка без кода — пустая строка.
    expect(serviceCode(new Error('[LIMIT_REACHED] later text'))).toBe('')
    expect(serviceCode(new Error('http 500 [ab]'))).toBe('')
    expect(serviceCode(new TypeError('Load failed'))).toBe('')
    expect(serviceCode(null)).toBe('')
  })

  test('serviceCode: маркер нехватки ядра, хвост Retry-After и ведущий «Error: »', () => {
    expect(serviceCode(new Error('insufficient-funds: {"code":"INSUFFICIENT_FUNDS"}'))).toBe('INSUFFICIENT_FUNDS')
    expect(cupError(new Error('insufficient-funds: {"code":"INSUFFICIENT_FUNDS"}'))).toBe('funds')
    expect(serviceCode('http 503: Кошелёк [WALLET_UNAVAILABLE]; Retry-After: 30')).toBe('WALLET_UNAVAILABLE')
    expect(cupError('http 503: Кошелёк [WALLET_UNAVAILABLE]; Retry-After: 30')).toBe('wallet')
    expect(serviceCode('Error: http 409: x [LIMIT_REACHED]')).toBe('LIMIT_REACHED')
    // Контроль: маркер не в начале, Retry-After не числом и код не в хвосте — кода нет.
    expect(serviceCode(new Error('text insufficient-funds: {}'))).toBe('')
    expect(serviceCode('http 503: x [WALLET_UNAVAILABLE]; Retry-After: soon')).toBe('')
    expect(serviceCode('http 503: x [WALLET_UNAVAILABLE]; Retry-After: 30 more')).toBe('')
  })

  test('cupError переводит коды сервиса, неизвестный код — network', () => {
    const table: [string, PurchaseError][] = [
      ['INSUFFICIENT_FUNDS', 'funds'], ['LIMIT_REACHED', 'limit'], ['SWITCH_USED', 'limit'], ['CUP_CLOSED', 'closed'],
      ['PURCHASES_CLOSED', 'closed'], ['SEASON_OVER', 'closed'], ['NOT_IN_HOUSE', 'closed'], ['WALLET_UNAVAILABLE', 'wallet'],
      ['PRICE_CHANGED', 'changed'], ['OFFER_CHANGED', 'changed'], ['KEY_REUSED', 'changed'],
    ]
    for (const [code, error] of table) {
      expect(cupError({ code })).toBe(error)
      expect(cupError(new Error(`http 409: text [${code}]`))).toBe(error)
    }
    expect(cupError({ code: 'SOMETHING_NEW' })).toBe('network')
    expect(cupError(new Error('http 500: oops [SOMETHING_NEW]'))).toBe('network')
    expect(cupError(new TypeError('Load failed'))).toBe('network')
  })
})

describe('Кубок: состояние подключения', () => {
  test('для входа нужен именно отказ авторизации', () => {
    expect(readFailure('unauthorized')).toBe('auth')
    expect(readFailure(new Error('http 401'))).toBe('auth')
    expect(readFailure('http 403: unauthorized')).toBe('network')
  })
  test('только CUP_OFF означает отсутствие сезона, не любой 404', () => {
    expect(readFailure('http 404: Cup inactive [CUP_OFF]')).toBe('off')
    expect(readFailure({code: 'CUP_OFF'})).toBe('off')
    expect(readFailure('http 404')).toBe('network')
  })
  test('ответ не по контракту отличается от ошибки сети', async () => {
    const invalid = createRemote(async () => ({}))
    expect(await invalid.read().catch(readFailure)).toBe('invalid')
    expect(readFailure(new TypeError('Load failed'))).toBe('network')
  })
})

test('Повтор заказа и чтение чека не добавляют второй сундук в кошелёк', async () => {
  const tiers: string[] = []
  const demo = createDemo('rich', pool(), Math.random, undefined, undefined, chest => tiers.push(chest.tier))
  const service = createRemote(createDemoServer(demo))
  await service.read()
  for (const [code, price] of [['common', 20], ['rare', 45], ['epic', 90]] as const) {
    const order = { code, price, requestId: `buy-${code}` }
    await service.buy(order)
    await service.buy(order)
    await service.receipt(order.requestId)
  }
  await service.buy(shards('no-chest'))
  expect(tiers).toEqual(['COMMON', 'RARE', 'EPIC'])
})
