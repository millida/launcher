import { describe, expect, test } from 'bun:test'
import { shownReward } from './rewardShown'

const item = { code: 'NY26_SNOWBALL_EMOTE', name: 'Снежок', slot: 'EMOTE', rarity: 'RARE', preview: null } as never

describe('reward the block may draw', () => {
  const cases: Array<{ reward: unknown; drawn: boolean; why: string }> = [
    { reward: { kind: 'ITEM', item }, drawn: true, why: 'an item reward with its item is drawn' },
    { reward: { kind: 'ITEM', item: null }, drawn: false, why: 'an item reward the service could not name is skipped, not read for rarity' },
    { reward: { kind: 'ITEM' }, drawn: false, why: 'an item reward without the field is skipped' },
    { reward: { kind: 'SHARDS', amount: 30 }, drawn: true, why: 'shards need no item' },
    { reward: null, drawn: false, why: 'no reward draws nothing' },
    { reward: undefined, drawn: false, why: 'an achievement without reward draws nothing' },
  ]
  for (const c of cases) test(c.why, () => expect(shownReward(c.reward as { kind: string } | null | undefined) !== null).toBe(c.drawn))
})
