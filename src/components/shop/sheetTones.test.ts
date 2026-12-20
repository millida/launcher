import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { itemTones, shownTone } from './sheetTones'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

type Way = { id: string }
const ways: Way[] = [{ id: 'DEER_EARS~black' }, { id: 'DEER_EARS~cream' }, { id: 'DEER_EARS~dark_brown' }, { id: 'DEER_EARS~light_brown' }]
/** Цены службы для расцветок не с карточки: ◆150 по цене гардероба, кремовая уже куплена. */
const wardrobe = new Map<string, number | null>([
  ['DEER_EARS~black', 150],
  ['DEER_EARS~cream', null],
  ['DEER_EARS~light_brown', 150],
])
/** Кружок: какую вещь и по какой цене купит окно на этой расцветке (null — цена карточки). */
const tone = (w: Way, price: number | null) => ({ code: w.id, price })

/** Что купит открывшееся окно: та расцветка, на которой оно открылось. */
const opened = (cardCode: string) => {
  const { tones, toneAt } = itemTones(ways, cardCode, (w) => wardrobe.get(w.id), tone)
  return tones ? tones[shownTone({ tones, toneAt }, null)] : null
}

describe('item sheet colorways', () => {
  it('opens on the colorway the player clicked, at the card price', () => {
    // Карточка ночного рынка: тёмно-коричневый за ◆90. Окно открывалось на чёрном за ◆150 —
    // при балансе ◆120 кнопка становилась «Купить · 100 ₽», и игрок получал QR вместо покупки за рубины.
    expect(opened('DEER_EARS~dark_brown'), 'the sheet must sell the clicked colorway, not the first one in the catalog').toEqual({ code: 'DEER_EARS~dark_brown', price: null })
  })

  it('keeps the catalog order of the dots and drops colorways without a price', () => {
    const { tones, toneAt } = itemTones(ways, 'DEER_EARS~dark_brown', (w) => wardrobe.get(w.id), tone)
    expect(tones?.map((t) => t.code)).toEqual(['DEER_EARS~black', 'DEER_EARS~dark_brown', 'DEER_EARS~light_brown'])
    expect(toneAt).toBe(1)
  })

  it('a card missing from the catalog counts as the first colorway', () => {
    expect(itemTones(ways, 'DEER_EARS~gold', (w) => wardrobe.get(w.id), tone).toneAt).toBe(0)
  })

  it('a single sellable colorway has no dots', () => {
    expect(itemTones(ways, 'DEER_EARS~black', () => null, tone)).toEqual({ tones: undefined, toneAt: 0 })
  })

  it('a dot picked in the sheet wins over the opening colorway', () => {
    const spec = { tones: [1, 2, 3], toneAt: 1 }
    expect(shownTone(spec, null)).toBe(1)
    expect(shownTone(spec, 2)).toBe(2)
    expect(shownTone(spec, 0)).toBe(0)
  })

  it('an index outside the dots falls back to the first one', () => {
    expect(shownTone({ tones: [1, 2], toneAt: 5 }, null)).toBe(0)
    expect(shownTone({ tones: [1, 2] }, null)).toBe(0)
    expect(shownTone(null, null)).toBe(0)
  })

  it('the shop passes the clicked colorway and the sheet opens on it', () => {
    const shop = source('./ShopKit.tsx')
    const open = shop.slice(shop.indexOf("kind: 'item',"), shop.indexOf('})', shop.indexOf("kind: 'item',")))
    expect(open, 'without toneAt the sheet opens on the first colorway of the catalog').toContain('toneAt')
    const sheet = source('./BuySheet.tsx')
    expect(sheet, 'the sheet must pick its colorway through shownTone, which honours toneAt').toContain('shownTone(asked,')
    expect(sheet, 'resetting the dot to 0 on every new sheet threw the clicked colorway away').not.toContain('setTone(0)')
  })
})
