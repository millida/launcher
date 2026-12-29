import { expect, test } from 'bun:test'
import type { CaseOpenView, CaseReward, Rarity } from '../../lib/rubies'
import { bestLook, rowOf, rowSum } from './filmRow'

const item = (code: string, rarity: Rarity, more: Partial<CaseReward> = {}): CaseReward => ({ kind: 'item', item: { code, name: code, slot: 'HAT', rarity, preview: null }, ...more }) as CaseReward
const coins = (kind: 'rubies' | 'shards', amount: number): CaseReward => ({ kind, amount }) as CaseReward
const open = (...rewards: CaseReward[]): CaseOpenView => ({ rewards, kind: rewards[0]!.item ? 'item' : (rewards[0]!.kind as 'rubies'), top: false })

test('ten chests: a prize for each, the best one closes the row', () => {
  const row = rowOf({ opens: [open(item('A', 'EPIC')), open(coins('shards', 5)), open(item('B', 'COMMON')), open(item('C', 'EPIC', { dup: true }))] })
  expect(row.map((p) => p.hero.r.item?.code ?? p.hero.r.kind)).toEqual(['shards', 'B', 'C', 'A'])
})
test('one chest is a row of one, an empty answer is an empty row', () => {
  expect(rowOf([item('A', 'RARE')])).toHaveLength(1)
  expect(rowOf([])).toHaveLength(0)
})
test('the end counts everything once: same things together, shards for a repeat stay on its card', () => {
  const sum = rowSum(rowOf({ opens: [
    open(item('A', 'RARE'), coins('shards', 5)),
    open(item('A', 'RARE', { dup: true, amount: 40 }), coins('shards', 40)),
    open(coins('rubies', 30)),
    open(item('B', 'MYTHIC')),
    open(coins('shards', 7)),
  ] }))
  expect(sum.things.map((x) => [x.s.r.item!.code, x.n, !!x.s.r.dup, x.back])).toEqual([['B', 1, false, 0], ['A', 2, false, 40]])
  expect([sum.rubies, sum.shards]).toEqual([30, 12])
})
test('pieces of one thing add up on one card', () => {
  const piece = (amount: number, have: number) => item('A', 'EPIC', { kind: 'fragments', amount, frag: { have, need: 25, done: false } })
  const [one] = rowSum(rowOf({ opens: [open(piece(3, 9)), open(piece(2, 6))] })).things
  expect([one!.n, one!.s.r.amount, one!.s.r.frag!.have]).toEqual([2, 5, 9])
})
test('the best look: one thing for each place, the rarest; pieces are not worn', () => {
  const place = (r: CaseReward) => (r.item!.slot === 'EMOTE' ? null : r.item!.slot)
  const on = (code: string, slot: string, rarity: Rarity, more: Partial<CaseReward> = {}) => { const r = item(code, rarity, more); return { ...r, item: { ...r.item!, slot } } }
  const { things } = rowSum(rowOf({ opens: [open(on('H1', 'HAT', 'RARE')), open(on('H2', 'HAT', 'EPIC')), open(on('W', 'WINGS', 'COMMON')), open(on('E', 'EMOTE', 'MYTHIC')), open(on('P', 'PET', 'RELIC', { kind: 'fragments', amount: 2, frag: { have: 2, need: 9 } }))] }))
  expect(bestLook(things, place).map((r) => r.item!.code)).toEqual(['H2', 'W'])
})
