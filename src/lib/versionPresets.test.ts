import { describe, expect, test } from 'bun:test'
import { PRESET_CARDS, isSoon, pickedSub, sortCards, verifiedSubs } from './versionPresets'

describe('versionPresets', () => {
  test('в списке только проверенные, свежая первой', () => {
    const c = PRESET_CARDS.find((x) => x.id === '1.21')!
    expect(verifiedSubs(c).map((s) => s.mc)).toEqual(['1.21.11', '1.21.4', '1.21.1'])
  })
  test('по умолчанию самая свежая, запомненная берётся, если она в списке', () => {
    const c = PRESET_CARDS.find((x) => x.id === '1.21')!
    expect(pickedSub(c, {})!.mc).toBe('1.21.11')
    expect(pickedSub(c, { '1.21': '1.21.1' })!.mc).toBe('1.21.1')
    expect(pickedSub(c, { '1.21': '1.21.8' })!.mc).toBe('1.21.11')
  })
  test('карточка без проверенных — «Скоро»', () => {
    expect(PRESET_CARDS.filter(isSoon).map((c) => c.id)).toEqual(['1.19', '1.18', '1.17'])
  })
  test('Via только у Fabric с 1.19.3', () => {
    for (const c of PRESET_CARDS) for (const s of c.subs) if (s.via) expect(s.loader).toBe('fabric')
  })
  test('сортировка: новые первыми', () => {
    expect(sortCards(PRESET_CARDS, 'new').map((c) => c.id).slice(0, 3)).toEqual(['26', '1.21', '1.20'])
  })
})
