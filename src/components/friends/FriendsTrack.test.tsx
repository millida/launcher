import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import type { InviteFriend, InviteOverview, InviteTier } from '../../lib/referrals'

const store = new Map<string, string>()
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as never
const { FriendsTrack, inOrder } = await import('./FriendsTrack')
const { tierArts } = await import('./InviteTrack')

const friend = (nickname: string, status: InviteFriend['status'], day: number): InviteFriend => ({ nickname, status, wait: null, playSeconds: 0, invitedAt: '', qualifiedAt: status === 'qualified' ? `2026-12-${10 + day}T00:00:00.000Z` : null })
const tier = (friends: number, more: Partial<InviteTier> = {}): InviteTier => ({ friends, plusDays: 3, chest: null, chestName: null, perks: [], delayed: false, reached: false, granted: false, ...more })
const legend = tier(50, {
  plusDays: 90,
  chest: 'DARK',
  chestName: 'Сундук Визера',
  perks: [
    { id: 'icon-legend', kind: 'icon', name: 'Легенда' },
    { id: 'badge-legend', kind: 'badge', name: 'Легенда' },
  ],
})
const overview = { qualified: 2, link: 'l', friends: [friend('Ждёт', 'pending', 0), friend('Второй', 'qualified', 5), friend('Первый', 'qualified', 1)], tiers: [tier(1, { reached: true }), tier(3), legend] } as unknown as InviteOverview

test('места занимают по очереди прихода, кто ещё играет — последним', () => {
  expect(inOrder(overview).map((f) => f.nickname)).toEqual(['Первый', 'Второй', 'Ждёт'])
})

test('за пятьдесят друзей один значок, иконка с тем же именем рядом не стоит', () => {
  expect(tierArts(legend, 48, (x: string) => x).map((a) => a.key)).toEqual(['plus', 'chest', 'badge-legend'])
})

test('мест сорок девять и крупная последняя награда; под лестницей — все пятьдесят без наград', () => {
  const html = renderToStaticMarkup(<FriendsTrack data={overview} nick="SlavaMine" />)
  expect(html.match(/class="ft-seat/g)).toHaveLength(49)
  expect(html.match(/class="ft-prize/g)).toHaveLength(2)
  expect(html).toContain('ft-last')
  expect(html.match(/ft-seat in/g)).toHaveLength(2)
  const plain = renderToStaticMarkup(<FriendsTrack data={overview} nick="SlavaMine" plain />)
  expect(plain.match(/class="ft-seat/g)).toHaveLength(50)
  expect(plain).not.toContain('ft-prize')
})

test('пока за пятьдесят только значок, он один и на крупной плашке', () => {
  const now = { ...overview, tiers: [tier(1), { ...legend, plusDays: 0, chest: null, chestName: null }] }
  const html = renderToStaticMarkup(<FriendsTrack data={now} nick="SlavaMine" />)
  expect(html.match(/class="legend-badge"/g)).toHaveLength(1)
})
