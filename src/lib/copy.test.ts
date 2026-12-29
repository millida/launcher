import { describe, expect, test } from 'bun:test'
import { WEAR, copyIn, readCopies, readCopy, readCopyPage, wearStep, wearText } from './copy'

describe('a numbered copy', () => {
  test('nothing is shown for an answer without the number or with a broken wear', () => {
    for (const bad of [undefined, null, {}, { number: 0, minted: 5, wear: 1 }, { number: 7, minted: 12 }, { number: 7, wear: 10_000 }, { number: '7', wear: 1 }]) expect(readCopy(bad)).toBeNull()
    expect(readCopy({ number: 7, minted: 12, wear: 214 })).toEqual({ number: 7, minted: 12, wear: 214 })
  })
  test('the count never falls behind the number it is shown with', () => {
    expect(readCopy({ number: 13, minted: 12, wear: 0 })?.minted).toBe(13)
  })
  test('the steps of wear cover the whole scale with the shares the service promises', () => {
    expect(WEAR.map((s) => (s.to - s.from) / 100)).toEqual([3, 37, 35, 25])
    expect([0, 299, 300, 3999, 4000, 7499, 7500, 9999].map((w) => wearStep(w).key)).toEqual(['mint', 'mint', 'clean', 'clean', 'worn', 'worn', 'rough', 'rough'])
    expect(wearText(214)).toMatch(/^0[.,]0214$/)
  })
  test('own numbers: a broken row does not take the others with it, a switched off service gives none', () => {
    expect(readCopies({ copies: { 'W~gold': { number: 3, minted: 9, wear: 10 }, BAD: { number: 0 } } })).toEqual({ 'W~gold': { number: 3, minted: 9, wear: 10 } })
    expect(readCopies({ message: 'Not Found' })).toEqual({})
    expect(copyIn({ W: { number: 3, minted: 9, wear: 10 } }, 'W~gold')?.number).toBe(3)
  })
  test('the page of a copy: a hidden profile gives no name, an unknown source is not shown', () => {
    const c = { number: 7, minted: 12, wear: 214, firstEdition: true, gotAt: '2026-11-14', firstNumber: { id: '1', name: 'mirellka', slug: null, at: '2026-10-02' } }
    expect(readCopyPage({ ...c, gotBy: null, source: 'case' })).toMatchObject({ by: null, first: true, from: 'Сундук', top: { name: 'mirellka', at: '2026-10-02' } })
    expect(readCopyPage({ ...c, gotBy: { id: '2', name: 'Kai', slug: 'kai' }, source: 'backfill' })).toMatchObject({ by: 'Kai', from: null })
    expect(['xray', 'shards', 'welcome', 'hours', 'toString'].map((source) => readCopyPage({ ...c, source })?.from)).toEqual(['Сундук', 'Магазин', 'Подарок', 'За игру', null])
    expect(readCopyPage({ ...c, firstNumber: { id: null, name: null, slug: null, at: '2026-10-02' } })?.top).toBeNull()
  })
})
