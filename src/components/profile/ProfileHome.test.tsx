import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import demo from '../../lib/demoProfile.json'
import { collect, parseRarities, type Thing } from '../../lib/collection'
import type { CosmeticItem } from '../../lib/gameProfile'
import { parseFlex, withCard, type ProfileFlex } from '../../lib/profileFlex'
import type { ProfileCard } from '../../lib/profile'
import type { ProfileFriend } from './ProfileHome'

const stored = new Map<string, string>()
const noop = () => {}
const scope = globalThis as unknown as Record<string, unknown>
scope.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, String(v)), removeItem: (k: string) => void stored.delete(k), clear: () => stored.clear(), key: () => null, length: 0 }
scope.sessionStorage = scope.localStorage
scope.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop })

const { ProfileHome } = await import('./ProfileHome')

const flexOf = (nick: 'SlavaMine' | '0'): ProfileFlex => {
  const p = demo[nick]
  return parseFlex(p.highlights, p.skins, { equipped: p.look })
}
const card: ProfileCard = { nick: 'Steve', skinUrl: null, slim: false, locked: false, tier: null, showcase: [], stats: null }
const rare = parseRarities({ players: 300_000, items: { T0: 5, T1: 90 }, sizes: [[1, 200_000], [40, 60]] })
const catalog = Array.from({ length: 60 }, (_, i): CosmeticItem => ({ id: 'T' + i, name: 'Вещь ' + i, slot: i % 2 ? 'WINGS' : 'HAT', access: 'PURCHASE', channel: i === 3 ? 'LEGACY' : 'SHOP', rarity: 'RARE', priceRubies: 100 }))
const things = (n: number): Thing[] => collect({ items: catalog.slice(0, n).map((i) => i.id), variants: {}, numbers: { T0: 3, T1: 250 } }, catalog, rare)
const has = (n: number, mine: string[] | null = null) => ({ things: things(n), rare, mine: mine && new Set(mine) })
const NONE = { things: [], rare, mine: null }
const friends: ProfileFriend[] = [{ id: 'a', nick: 'Kirpich', online: true, doing: 'В сети' }, { id: 'b', nick: 'Zaya', online: false, doing: '' }]
const page = (flex: ProfileFlex, own: boolean, pals: ProfileFriend[] = [], got: Parameters<typeof ProfileHome>[0]['got'] | 'едут' = NONE) =>
  renderToStaticMarkup(<ProfileHome card={card} nick="Steve" flex={flex} got={got === 'едут' ? undefined : got} own={own} status={null} acts={() => null} friends={pals} onPin={own ? noop : undefined} />)
const count = (html: string, what: string) => html.split(what).length - 1

describe('страница игрока', () => {
  test('новичок видит, с чего начать, а не нули', () => {
    const html = page(flexOf('0'), true)
    expect(count(html, 'pfh-num ')).toBe(0)
    for (const text of ['Зайди на сервер', 'Надень первую вещь', 'Позови друга']) expect(html).toContain(text)
  })

  test('на пустой чужой странице никого никуда не зовут', () => {
    const html = page(flexOf('0'), false)
    expect(html).not.toContain('pfh-start')
    expect(html).not.toContain('Любимые')
    expect(html).not.toContain('Коллекция')
    expect(html).toContain('Steve')
  })

  test('у игрока часы с графиком, серия, три сервера, вся коллекция и друзья', () => {
    const flex = flexOf('SlavaMine')
    expect(flex.servers.length).toBeGreaterThan(3)
    const html = page(flex, true, friends, has(12))
    expect(count(html, 'pfh-num ')).toBe(2)
    expect(count(html, '<i style="height')+ count(html, '<i class="is-off"')).toBe(14)
    expect(count(html, 'data-track="profile_server"')).toBe(3)
    expect(count(html, 'pfc-big')).toBe(4)
    expect(count(html, 'class="pfc-cell')).toBe(8)
    expect(count(html, 'data-track="profile_friend"')).toBe(2)
    expect(html).not.toContain('pfh-start')
  })

  test('ноль среди чисел пропускается, остальные стоят', () => {
    const flex = { ...flexOf('SlavaMine'), streak: null }
    const html = page(flex, true, friends)
    expect(count(html, 'pfh-num ')).toBe(1)
    expect(html).not.toContain('i-flame')
  })

  test('друзья — плитки экрана «Друзья»: в сети первыми, у каждого видно, где он', () => {
    const pals = [{ id: 'b', nick: 'Zaya', online: false, doing: '2 дня назад' }, { id: 'a', nick: 'Kirpich', online: true, doing: 'FunTime' }]
    const html = page(flexOf('SlavaMine'), true, pals)
    expect(count(html, 'pfh-pal')).toBe(2)
    expect(html).toContain('Позвать друга')
    expect(page(flexOf('SlavaMine'), false, pals)).not.toContain('Позвать друга')
    for (const text of ['Kirpich', 'FunTime', 'Zaya', '2 дня назад']) expect(html).toContain(text)
  })

  test('служба чисел не прислала — страница та же, только без уровня; серверы берутся из счётчика лаунчера', () => {
    const own = { ...card, stats: { hours: 57, friends: 0, owned: 0 } }
    const html = page(withCard(parseFlex(null, null), own), true, [], has(2))
    expect(html).toContain('57')
    expect(html).toContain('Вещь 0')
    expect(html).not.toContain('pfh-level')
    const played = page(withCard(null, own, 0, { servers: [{ key: 'mc.a.ru', label: 'Анархия', seconds: 36_000 }], streak: 3 }), true)
    expect(played).toContain('Анархия')
    expect(played).not.toContain('Зайди на сервер')
    expect(page(withCard(parseFlex(null, null), own), false)).not.toContain('pfh-start')
  })

  test('вещи не узнали — ни пустой коллекции, ни совета надеть первую; ещё едут — на их месте заготовки', () => {
    const lost = page(flexOf('SlavaMine'), true, friends, null)
    expect(lost).not.toContain('Коллекция')
    expect(lost).not.toContain('Надень первую вещь')
    expect(count(page(flexOf('SlavaMine'), true, friends, 'едут'), 'pfc-wait')).toBe(4)
  })

  test('большая коллекция рисуется частями: первый ряд крупно и тридцать шесть клеток', () => {
    const html = page(flexOf('SlavaMine'), true, [], has(60))
    expect(count(html, 'pfc-big')).toBe(4)
    expect(count(html, 'class="pfc-cell')).toBe(36)
    expect(html).toContain('pfc-end')
    expect(html.replace(/\s/g, ' ')).toContain('6 000')
  })

  test('доля, номер из первой сотни и «Больше не продаётся» — только когда это правда', () => {
    const html = page(flexOf('SlavaMine'), true, [], has(4)).replace(/\s/g, ' ')
    for (const text of ['0,002 % игроков', '0,03 % игроков', '№ 3', 'Больше не продаётся']) expect(html).toContain(text)
    expect(html).not.toContain('№ 250')
    expect(html).not.toContain('Хочу')
  })

  test('на чужой странице видно, чего у меня нет; снятую с продажи вещь «Хочу» не зовёт', () => {
    const html = page(flexOf('SlavaMine'), false, [], has(12, ['T0', 'T5']))
    expect(html).toMatch(/Нет у тебя <b>10<\/b>/)
    expect(html).toMatch(/Общие <b>2<\/b>/)
    expect(count(html, 'data-track="profile_want"')).toBe(3)
    expect(count(html, 'can-want')).toBe(6)
    expect(html).not.toContain('pfc-pin')
    expect(page(flexOf('SlavaMine'), false, [], has(12))).not.toContain('Нет у тебя')
  })

  test('полка: кубок за второе место, вещь не в продаже и ранний номер; нечего поставить — полки нет', () => {
    const html = page(flexOf('SlavaMine'), true, [], has(12))
    expect(count(html, 'class="pfh-tr ')+ count(html, 'class="pfh-tr"')).toBe(3)
    expect(html).toContain('/profile/cup.png')
    expect(html).not.toContain('skull')
    expect(page({ ...flexOf('0') }, true)).not.toContain('pfh-shelf')
  })

  test('у трёх серверов три разных арта', () => {
    const html = page(flexOf('SlavaMine'), true)
    const arts = [...html.matchAll(/pfh-srv-art" style="background-image:url\(([^)]+)\)/g)].map((m) => m[1])
    expect(arts).toHaveLength(3)
    expect(new Set(arts).size).toBe(3)
  })

  test('длинный ник набирается мельче, чтобы встать в карточку', () => {
    const long = renderToStaticMarkup(<ProfileHome card={card} nick="Alexander_Minecr" flex={flexOf('0')} got={null} own={false} status={null} acts={() => null} friends={[]} />)
    expect(long).toContain('is-long')
    expect(page(flexOf('0'), false)).not.toContain('is-long')
  })
})
