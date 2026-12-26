import { describe, expect, test } from 'bun:test'
import { isSeen, momentOf, nextEdge, pickAnnouncement, readAnnouncements, trimSeen, type Announcement } from './announce'

const sale = { id: 'sale20', kind: 'promo', from: '2026-12-26T05:15:00Z', to: '2027-01-02T21:00:00Z', title: { ru: '−20 % на вещи', en: '20% off items' }, button: { ru: 'Смотреть' }, go: 'shop', art: 'https://cdn.millida.net/a/sale.webp' }
const night = { id: 'ny27', kind: 'newyear', from: '2026-12-31T23:00:00', to: '2027-01-01T01:00:00', localTime: true }
const read = (items: unknown[], locale = 'ru') => readAnnouncements({ now: '2026-12-26T06:00:00Z', items }, locale).list
const at = (s: string) => new Date(s).getTime()

describe('announcements', () => {
  test('the text comes in the language of the player, then in English', () => {
    expect(read([sale])[0]!.title).toBe('−20 % на вещи')
    expect(read([sale], 'de')[0]!.title).toBe('20% off items')
    expect(read([sale], 'pt-BR')[0]!.button).toBe('Смотреть')
  })
  test('the New Year night goes by the clock of the player, the sale by the clock of the service', () => {
    const [n] = read([night])
    expect(new Date(n!.from).getHours()).toBe(23)
    expect(n!.to - n!.from).toBe(2 * 3_600_000)
    expect(momentOf('2026-12-31T23:00:00', false)).toBeNaN()
    expect(momentOf('2026-12-31T23:00:00Z', false)).toBe(Date.UTC(2026, 11, 31, 23))
  })
  test('a broken line is dropped, a stranger address is not opened', () => {
    expect(read([null, 'x', { ...sale, id: '' }, { ...sale, title: '' }, { ...sale, to: sale.from }, { ...sale, from: 'завтра' }, { ...sale, kind: 'survey' }])).toEqual([])
    const [a] = read([{ ...sale, go: 'https://millida.net.evil.com/x', art: 'http://cdn.millida.net/a.png' }])
    expect([a!.go, a!.art]).toEqual(['', ''])
    expect(read([{ ...sale, go: 'javascript:alert(1)' }])[0]!.go).toBe('')
    expect(read([{ ...sale, text: null, button: null, go: null, art: null }])[0]).toMatchObject({ text: '', button: '', go: '', art: '' })
    expect(read([{ ...sale, go: 'https://millida.net/launcher' }])[0]!.go).toBe('https://millida.net/launcher')
  })
  test('one window at a time, in the order of the service; a closed one does not come back', () => {
    const list = read([night, sale])
    const now = list[0]!.from + 60_000
    expect(pickAnnouncement(list, {}, now)?.id).toBe('ny27')
    expect(pickAnnouncement(list, { ny27: now }, now)?.id).toBe('sale20')
    expect(pickAnnouncement(list, { ny27: now, sale20: now }, now)).toBeNull()
    expect(pickAnnouncement(list, {}, list[0]!.from - 1)?.id).toBe('sale20')
  })
  test('«once: false» comes back the next day', () => {
    const a: Pick<Announcement, 'id' | 'once'> = { id: 'x', once: false }
    expect(isSeen(a, { x: at('2026-12-26T10:00:00') }, at('2026-12-26T20:00:00'))).toBe(true)
    expect(isSeen(a, { x: at('2026-12-26T10:00:00') }, at('2026-12-27T09:00:00'))).toBe(false)
  })
  test('an open launcher knows when to look again', () => {
    const list = read([night])
    expect(nextEdge(list, list[0]!.from - 5)).toBe(list[0]!.from)
    expect(nextEdge(list, list[0]!.from + 5)).toBe(list[0]!.to)
    expect(nextEdge(list, list[0]!.to)).toBe(Infinity)
  })
  test('old marks do not pile up', () => {
    const now = at('2027-03-01T00:00:00')
    expect(trimSeen({ old: at('2026-12-26T00:00:00'), new: now - 1 }, now)).toEqual({ new: now - 1 })
  })
})
