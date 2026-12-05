import { describe, expect, test } from 'bun:test'
import {
  voiceOnlyRefusal,
  LAUNCH_FRESH_MS,
  launchAgreed,
  launchBlock,
  launchToRun,
  nextLaunch,
  lfgTagsOk,
  normalizePartyCode,
  partyCodeOk,
  sameIdentity,
  slotPlan,
  slotSpot,
  huddleSpot,
  seatFor,
  mateToAsk,
  pickMate,
  MATE_TAGS,
  type LfgCard,
  type LfgTags,
  type Party,
  type PartyMember,
} from './party'

const member = (userId: string, joinedAt: number, extra: Partial<PartyMember> = {}): PartyMember => ({
  userId,
  nickname: userId,
  avatarUrl: null,
  role: 'member',
  ready: false,
  joinedAt,
  have: null,
  ...extra,
})

describe('party code', () => {
  const CASES: Array<[string, boolean, string]> = [
    ['AB23CD45', true, 'код как его выдал сервер'],
    ['ab23-cd45', true, 'код диктуют голосом и печатают строчными с дефисом'],
    ['https://millida.net/party/AB23CD45', true, 'друг вставляет всю ссылку'],
    ['AB23CD4', false, 'короткий код не должен уходить в запрос'],
    ['AB23CD4O', false, 'O путают с 0, в алфавите её нет'],
    ['../../x', false, 'код становится сегментом пути запроса'],
    ['', false, 'пустой ввод'],
  ]
  for (const [raw, ok, why] of CASES) {
    test(why, () => {
      expect(partyCodeOk(raw), `«${raw}»: ${why}`).toBe(ok)
    })
  }
  test('нормализация убирает всё, кроме букв и цифр', () => {
    expect(normalizePartyCode(' ab23-cd45 ')).toBe('AB23CD45')
  })
})

describe('slotPlan', () => {
  test('по умолчанию трое слотов рядом с персонажем, первый справа', () => {
    const plan = slotPlan(4, [member('me', 1)], 'me')
    expect(plan.cells.map((c) => c.side), 'пустых слотов должно быть capacity-1 и они чередуются').toEqual([
      'right',
      'left',
      'right',
    ])
    expect(plan.cells.every((c) => c.member === null), 'себя в слот не ставим: я — центральный персонаж').toBe(true)
    expect(plan.size).toBe('lg')
  })

  test('участники встают в порядке входа, свободные места — пустые слоты', () => {
    const plan = slotPlan(4, [member('b', 3), member('me', 1), member('a', 2)], 'me')
    expect(plan.cells.map((c) => c.member?.userId ?? null)).toEqual(['a', 'b', null])
  })

  test('большая пати уменьшает фигуры, чтобы оба фланга поместились', () => {
    expect(slotPlan(6, [], 'me').size, 'по три с каждой стороны').toBe('md')
    expect(slotPlan(8, [], 'me').size, 'по четыре с каждой стороны').toBe('sm')
  })

  test('если состав больше вместимости (вместимость уменьшили), никого не прячем', () => {
    const plan = slotPlan(2, [member('me', 1), member('a', 2), member('b', 3)], 'me')
    expect(plan.cells.length).toBe(2)
  })
})

describe('launchToRun', () => {
  const target = { kind: 'version' as const, ref: '1.21.4', version: '1.21.4', title: 'x', game: '1.21.4' }
  const CASES: Array<[number, number, number, boolean, string]> = [
    [2, 1, 1000, true, 'новый запуск лидера'],
    [1, 1, 1000, false, 'уже обработанный запуск не повторяем'],
    [2, 1, LAUNCH_FRESH_MS + 1, false, 'старый запуск после перезапуска лаунчера не стартует игру'],
  ]
  for (const [seq, last, age, run, why] of CASES) {
    test(why, () => {
      const got = launchToRun({ seq, at: 0, addr: null, target }, last, age)
      expect(!!got, why).toBe(run)
    })
  }
})

describe('nextLaunch', () => {
  const target = { kind: 'server' as const, ref: 'mc.example.net:25565', version: '', title: 'x', game: '' }
  const party = (id: string, seq: number | null, at = 0): Party => ({
    id,
    leaderId: 'lead',
    capacity: 3,
    maxCapacity: 8,
    target,
    targetRev: 1,
    members: [member('lead', 1, { role: 'leader' }), member('me', 2)],
    launch: seq === null ? null : { seq, at, addr: null, target },
    voice: [],
    rev: 1,
  })

  test('зашёл в пати после её запуска — старый запуск это история, игра не стартует', () => {
    const got = nextLaunch(party('p1', 4, 1000), { party: '', seq: 0 }, 2000)
    expect(got.run).toBeNull()
    expect(got.mark).toEqual({ party: 'p1', seq: 4 })
  })

  test('лидер запустил, пока я в пати — игра стартует один раз', () => {
    const first = nextLaunch(party('p1', 5, 1000), { party: 'p1', seq: 4 }, 2000)
    expect(first.run?.seq).toBe(5)
    expect(nextLaunch(party('p1', 5, 1000), first.mark, 3000).run).toBeNull()
  })

  test('номера запусков прошлой пати не глушат первый запуск новой', () => {
    const joined = nextLaunch(party('p2', null), { party: 'p1', seq: 7 }, 1000)
    expect(joined.mark).toEqual({ party: 'p2', seq: 0 })
    expect(nextLaunch(party('p2', 1, 1500), joined.mark, 2000).run?.seq).toBe(1)
  })

  test('без пати отметка не теряется: вернулся в ту же пати — старые запуски не повторяются', () => {
    const mark = { party: 'p1', seq: 3 }
    expect(nextLaunch(null, mark, 1000)).toEqual({ run: null, mark })
    expect(nextLaunch(party('p1', 3, 900), mark, 1000).run).toBeNull()
  })
})

describe('seatFor', () => {
  const party = (members: number, capacity: number, leaderId = 'm0'): Party => ({
    id: 'p', leaderId, capacity, maxCapacity: 8, target: null, targetRev: 0,
    members: Array.from({ length: members }, (_, i) => member('m' + i, i, i === 0 ? { role: 'leader' } : {})),
    launch: null, voice: [], rev: 1,
  })
  test('свободное место — зовём как есть', () => expect(seatFor(party(2, 3), 'm0')).toBe('free'))
  test('без пати место есть: пати создастся', () => expect(seatFor(null, 'm0')).toBe('free'))
  test('полная пати у лидера раздвигается, а не гасит «Позвать»', () => expect(seatFor(party(3, 3), 'm0')).toBe('grow'))
  test('участник полную пати не раздвигает', () => expect(seatFor(party(3, 3), 'm1')).toBe('full'))
  test('у предела службы мест нет и у лидера', () => expect(seatFor(party(8, 8), 'm0')).toBe('full'))
})

describe('huddleSpot', () => {
  test('пати при открытой панели стоит слева: каждый следующий левее и глубже, но теснее полукруга', () => {
    const spots = [0, 1, 2].map(huddleSpot)
    for (const s of spots) expect(s.x).toBeLessThan(0)
    for (let i = 1; i < spots.length; i += 1) {
      expect(spots[i]!.x).toBeLessThan(spots[i - 1]!.x)
      expect(spots[i]!.z).toBeLessThan(spots[i - 1]!.z)
    }
    expect(spots[0]).toEqual(slotSpot(0, 'left'))
    expect(spots[1]!.x).toBeGreaterThan(slotSpot(2, 'left').x)
  })
})

describe('launchBlock', () => {
  const target = { kind: 'build' as const, ref: 'AB23CD45', version: '2026-10-09', title: 'x', game: '1.20.1' }
  const party = (members: PartyMember[]): Party => ({
    id: 'p',
    leaderId: 'lead',
    capacity: 4,
    maxCapacity: 8,
    target,
    targetRev: 1,
    members,
    launch: null,
    voice: [],
    rev: 1,
  })
  test('все готовы с той же сборкой — можно запускать', () => {
    const have = { kind: target.kind, ref: target.ref, version: target.version }
    expect(launchBlock(party([member('lead', 1, { role: 'leader' }), member('a', 2, { ready: true, have })]))).toBeNull()
  })
  test('готов, но с другой версией сборки — не пускаем: зайдут с разным набором модов', () => {
    const have = { kind: target.kind, ref: target.ref, version: 'old' }
    const b = launchBlock(party([member('lead', 1, { role: 'leader' }), member('a', 2, { ready: true, have })]))
    expect(b && b.kind, 'версия сборки у участника не совпала с выбранной лидером').toBe('not_ready')
  })
  test('без выбранной цели запуска нет', () => {
    expect(launchBlock({ ...party([]), target: null })).toEqual({ kind: 'no_target' })
  })
  test('sameIdentity не считает пустое совпадением', () => {
    expect(sameIdentity(null, null)).toBe(false)
  })

  const have = { kind: target.kind, ref: target.ref, version: target.version }
  const launch = { seq: 2, at: 0, addr: 'play.example.net:25565', target }
  const AGREED: Array<[string, Partial<PartyMember>, boolean, string]> = [
    ['a', { ready: true, have }, true, 'участник сам нажал «Готов» на эту сборку — запуск лидера стартует игру'],
    ['a', { ready: false, have }, false, 'без своего «Готов» чужой запуск игру не стартует и на сервер не ведёт'],
    ['a', { ready: true, have: { ...have, version: 'old' } }, false, '«Готов» был на другую версию сборки — это не согласие на эту'],
    ['a', { ready: true, have: null }, false, 'готовность без сборки ничего не подтверждает'],
    ['lead', { ready: false, have: null }, true, 'лидер запускает сам, ему своя отметка не нужна'],
  ]
  for (const [who, mine, run, why] of AGREED) {
    test('launchAgreed: ' + why, () => {
      const p = party([member('lead', 1, { role: 'leader' }), member('a', 2, mine)])
      expect(launchAgreed(p, launch, who), why).toBe(run)
    })
  }
})

describe('lfgTagsOk', () => {
  const base: LfgTags = { mode: 'survival', version: '1.21.4', pack: '', lang: 'ru', region: 'eu', voice: true, time: 'now' }
  const CASES: Array<[Partial<LfgTags>, boolean, string]> = [
    [{}, true, 'обычная карточка'],
    [{ version: '' }, true, 'версия не важна'],
    [{ pack: 'Позвони мне 8-900' }, false, 'свободный текст в теге — канал для контакта с ребёнком'],
    [{ version: '1.21 напиши в дс' }, false, 'свободный текст под видом версии'],
    [{ mode: 'dating' as LfgTags['mode'] }, false, 'режим вне списка'],
  ]
  for (const [patch, ok, why] of CASES) {
    test(why, () => {
      expect(lfgTagsOk({ ...base, ...patch }), why).toBe(ok)
    })
  }
})

describe('slotSpot', () => {
  const cases: { index: number; side: 'left' | 'right'; why: string; check: (s: { x: number; z: number; yaw: number }) => boolean }[] = [
    { index: 0, side: 'right', why: 'first seat stands to the right of me', check: (s) => s.x > 0 },
    { index: 1, side: 'left', why: 'second seat mirrors the first on the left', check: (s) => s.x < 0 },
    { index: 0, side: 'right', why: 'seats stand behind me, never in front', check: (s) => s.z < 0 },
    { index: 0, side: 'right', why: 'a right seat turns toward the centre', check: (s) => s.yaw < 0 },
    { index: 1, side: 'left', why: 'a left seat turns toward the centre', check: (s) => s.yaw > 0 },
  ]
  for (const c of cases) test(c.why, () => expect(c.check(slotSpot(c.index, c.side))).toBe(true))

  test('outer seats step further out and further back, forming an arc', () => {
    const near = slotSpot(0, 'right')
    const far = slotSpot(2, 'right')
    expect(far.x).toBeGreaterThan(near.x)
    expect(far.z).toBeLessThan(near.z)
  })

  test('neighbouring seats keep a body width between them so models never overlap', () => {
    const a = slotSpot(0, 'right')
    const b = slotSpot(2, 'right')
    expect(b.x - a.x).toBeGreaterThanOrEqual(12)
    expect(a.x).toBeGreaterThanOrEqual(16)
  })
})

describe('pickMate', () => {
  const card = (id: string, extra: Partial<LfgCard> = {}, tags: Partial<LfgTags> = {}): LfgCard => ({
    id,
    user: { userId: 'u-' + id, nickname: id, avatarUrl: null },
    tags: { ...MATE_TAGS, ...tags },
    size: 1,
    capacity: 3,
    createdAt: 0,
    expiresAt: 0,
    requested: false,
    ...extra,
  })
  const cases: { why: string; cards: LfgCard[]; want: string | null }[] = [
    { why: 'nobody searching gives no match, so the player opens his own party instead', cards: [], want: null },
    { why: 'my own card is never picked', cards: [card('me', { user: { userId: 'me', nickname: 'me', avatarUrl: null } })], want: null },
    { why: 'a full party is skipped, joining it would bounce', cards: [card('full', { size: 3 })], want: null },
    { why: 'a party already asked is not asked twice', cards: [card('asked', { requested: true })], want: null },
    { why: 'same mode beats a fuller party in another mode', cards: [card('pvp', { size: 2 }, { mode: 'pvp' }), card('same')], want: 'same' },
    { why: 'among equal ones the fuller party wins, the match forms sooner', cards: [card('one'), card('two', { size: 2 })], want: 'two' },
  ]
  for (const c of cases) test(c.why, () => expect(pickMate(c.cards, 'me', MATE_TAGS)?.id ?? null).toBe(c.want))
})

describe('mateToAsk', () => {
  const card = (userId: string, createdAt: number, extra: Partial<LfgCard> = {}): LfgCard => ({
    id: 'c-' + userId,
    user: { userId, nickname: userId, avatarUrl: null },
    tags: { ...MATE_TAGS },
    size: 1,
    capacity: 3,
    createdAt,
    expiresAt: 0,
    requested: false,
    ...extra,
  })
  const cases: { why: string; cards: LfgCard[]; mine: LfgCard | null; me: string; want: string | null }[] = [
    { why: 'without my own card nobody is asked: the search has not opened yet', cards: [card('a', 1)], mine: null, me: 'me', want: null },
    { why: 'the newer card asks the older one', cards: [card('a', 1), card('me', 5)], mine: card('me', 5), me: 'me', want: 'c-a' },
    { why: 'the older card waits to be asked, or both would end up in different parties', cards: [card('a', 9), card('me', 5)], mine: card('me', 5), me: 'me', want: null },
    { why: 'the same instant is settled by id, so exactly one side asks', cards: [card('a', 5), card('me', 5)], mine: card('me', 5), me: 'me', want: 'c-a' },
    { why: 'and the other side of that tie stays put', cards: [card('z', 5), card('me', 5)], mine: card('me', 5), me: 'me', want: null },
    { why: 'a card already asked is not asked again on the next scan', cards: [card('a', 1, { requested: true })], mine: card('me', 5), me: 'me', want: null },
  ]
  for (const c of cases) test(c.why, () => expect(mateToAsk(c.cards, c.mine, c.me, MATE_TAGS)?.id ?? null).toBe(c.want))
})

describe('voiceOnlyRefusal', () => {
  // 17.11.2026: отказ службы про голос обрывал запуск сборки в пати.
  const cases: Array<[unknown, boolean, string]> = [
    [new Error('Голосовой чат работает только в публичной игре'), true, 'примечание про голос не держит запуск'],
    ['Voice chat is only available in a public game', true, 'английский текст службы — тоже про голос'],
    [new Error('Сначала выбери цель'), false, 'настоящий отказ остаётся отказом'],
    [new Error('http 403'), false, 'голый код не про голос'],
    [null, false, 'пустая ошибка'],
  ]
  for (const [e, want, why] of cases) test(why, () => expect(voiceOnlyRefusal(e)).toBe(want))
})
