import { beforeEach, describe, expect, mock, test } from 'bun:test'

type Row = { item: { code: string }; have: number; need: number; topUp: number }

let rows: Row[] | null = []
let owned: string[] = []
let balance = 0
let charge: () => Promise<unknown> = async () => ({ balance: 0, granted: [] })
let asked: string[] = []
let toasts: string[] = []
let outcomes: unknown[][] = []
let answer = true

mock.module('../../lib/rubies', () => ({
  loadWorkshop: async () => {
    if (!rows) throw new Error('offline')
    return { fragments: rows }
  },
  loadBalance: async () => ({ balance }),
  completeFragments: () => charge(),
}))
mock.module('../../lib/gameProfile', () => ({ loadCosmeticOwned: async () => ({ items: owned }) }))
mock.module('../../lib/purchaseTrack', () => ({ purchaseFlow: () => (...a: unknown[]) => void outcomes.push(a) }))
mock.module('../../state/confirm', () => ({ uiConfirm: async (text: string) => (asked.push(text), answer) }))
mock.module('../../state/ui', () => ({ showToast: (m: string) => void toasts.push(m), useUi: { getState: () => ({ screen: 'rubies', setScreen: () => {} }) } }))
mock.module('./packNeed', () => ({ openPackNeed: () => {} }))
mock.module('./rarity', () => ({ word: () => 'рубинов' }))

const { topUpFragments, topUpPaysOff } = await import('./topUp')
const item = { code: 'katana', name: 'Катана' }
const row = (have: number, topUp: number): Row => ({ item: { code: 'katana' }, have, need: 15, topUp })
const run = (price = 80) => topUpFragments(item, price, { have: 14, need: 15 }, { from: 'shop', balance: 100 })
const fails = (message: string) => async () => {
  throw new Error(message)
}

beforeEach(() => {
  rows = [row(14, 80)]
  owned = []
  balance = 100
  asked = []
  toasts = []
  outcomes = []
  answer = true
})

describe('topping up or buying whole', () => {
  const cases: Array<[number, number | null | undefined, boolean, string]> = [
    [1380, 1190, false, 'epic 1/70 with Diamond: the whole item is cheaper'],
    [4170, 3770, false, 'legendary 1/120 with PLUS: the whole item is cheaper'],
    [80, 1190, true, 'nearly collected: topping up is cheaper'],
    [500, 500, false, 'the same price: the ordinary purchase'],
    [500, null, true, 'not sold whole: topping up is the only way'],
    [500, undefined, true, 'no whole price known'],
  ]
  for (const [topUp, whole, want, why] of cases) test(why, () => expect(topUpPaysOff(topUp, whole)).toBe(want))
})

describe('a top-up that answered with an error', () => {
  test('charged and granted but the answer was lost: the item is theirs, no rubies are asked for', async () => {
    charge = async () => {
      rows = []
      owned = ['katana']
      balance = 20
      throw new Error('http 504')
    }
    expect(await run()).toEqual({ balance: 20, granted: [] })
    expect(asked).toHaveLength(1)
    expect(toasts).toEqual([])
    expect(outcomes).toEqual([[true]])
  })

  test('the item is gone from the fragments but not owned: the error is shown, no rubies are asked for', async () => {
    charge = async () => {
      rows = []
      balance = 20
      throw new Error('http 502')
    }
    expect(await run()).toBeNull()
    expect(asked).toHaveLength(1)
    expect(toasts).toHaveLength(1)
  })

  test('the fragments did not load: a low balance proves nothing', async () => {
    charge = async () => {
      rows = null
      balance = 20
      throw new Error('http 502')
    }
    expect(await run()).toBeNull()
    expect(asked).toHaveLength(1)
    expect(toasts).toHaveLength(1)
  })

  test('still not collected and the balance is short: rubies are offered', async () => {
    balance = 20
    charge = fails('http 400')
    expect(await run()).toBeNull()
    expect(asked).toHaveLength(2)
    expect(outcomes).toEqual([[false, 'insufficient']])
  })

  test('the price changed: asked once more with the new one', async () => {
    let calls = 0
    charge = async () => {
      if (calls++) return { balance: 5, granted: [] }
      rows = [row(13, 90)]
      throw new Error('http 409')
    }
    expect(await run()).toEqual({ balance: 5, granted: [] })
    expect(asked).toHaveLength(2)
  })

  test('a price that keeps changing is not asked for ever', async () => {
    let have = 13
    charge = async () => {
      rows = [row(have, 100 - have--)]
      throw new Error('http 409')
    }
    expect(await run()).toBeNull()
    expect(asked).toHaveLength(2)
    expect(toasts).toHaveLength(1)
  })
})
