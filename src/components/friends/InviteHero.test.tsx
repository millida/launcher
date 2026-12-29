import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { giftColumns, inviteeGifts } from '../../lib/inviteGifts'
import type { InviteOverview } from '../../lib/referrals'
import { InviteHero } from './InviteHero'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

const overview: InviteOverview = {
  code: 'ABCD',
  link: 'https://example.com/i/ABCD',
  deepLink: 'millida://i/ABCD',
  qualified: 1,
  pending: 0,
  perFriendPlusDays: 3,
  rules: { playSeconds: 3600, playDays: 1, dailyLimit: 5, accountCap: 50 },
  perks: [],
  invitee: null,
  earned: { plusDays: 0, chests: 0 },
  tiers: [],
  next: null,
  friends: [],
  invitedBy: null,
  canApply: false,
}

describe('gift tiles take as many columns as there are gifts', () => {
  const cases: Array<[string, Parameters<typeof inviteeGifts>[0], number]> = [
    ['the service named no currency: chest and PLUS fill the row, no empty column on the right', undefined, 2],
    ['shards from the service add their tile', { shards: 30 }, 3],
    ['rubies from an older service add their tile', { rubies: 50 }, 3],
  ]
  for (const [why, from, tiles] of cases) {
    test(why, () => {
      const gifts = inviteeGifts(from)
      expect(gifts).toHaveLength(tiles)
      expect(giftColumns(gifts), 'the grid reads its column count from --gifts').toEqual({ '--gifts': tiles } as never)
    })
  }

  test('the invite card tells the grid how many tiles it draws', () => {
    const html = renderToStaticMarkup(<InviteHero data={overview} onCopy={() => {}} />)
    const tiles = html.split('class="inv-bonus-gift"').length - 1
    expect(tiles).toBeGreaterThan(0)
    expect(html, 'without the count the grid keeps three columns for two tiles').toContain(`class="inv-bonus-gifts" style="--gifts:${tiles}"`)
  })

  const grids: Array<[string, RegExp, string]> = [
    ['the invite card', /\.inv-bonus-gifts \{[^}]*grid-template-columns: repeat\(var\(--gifts, 3\), minmax\(0, 1fr\)\)/, 'a fixed repeat(3, …) leaves an empty column when the service names no currency'],
    ['the onboarding step', /\.onb-ref-gifts \{[^}]*grid-template-columns: repeat\(var\(--gifts, 3\), minmax\(0, 1fr\)\)/, 'the «Кто тебя позвал?» tiles share the rule with the invitee card'],
  ]
  for (const [where, rule, why] of grids) {
    test(`${where}: columns come from the tile count`, () => {
      expect(source('../../styles/pixel/invite.css'), why).toMatch(rule)
    })
  }

  test('the onboarding step passes the tile count to its grid', () => {
    expect(source('../../modals/Onboarding.tsx')).toContain('<div className="onb-ref-gifts" style={giftColumns(gifts)}>')
  })
})
