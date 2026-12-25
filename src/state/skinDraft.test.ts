import { describe, expect, test } from 'bun:test'
import { draftPngOk, draftUrl, parseSkinDraft } from './skinDraft'

const q = (s: string) => new URLSearchParams(s)
const png = (w: number, h: number, extra = 0) => {
  const b = new Uint8Array(33 + extra)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  new DataView(b.buffer).setUint32(16, w)
  new DataView(b.buffer).setUint32(20, h)
  return 'data:image/png;base64,' + Buffer.from(b).toString('base64')
}

describe('скин из редактора сайта', () => {
  const id = 'aZ09_-aZ09_-aZ09_-aZ09'
  test('номер и руки из ссылки', () => {
    expect(parseSkinDraft(q(`draft=${id}&arms=slim`))).toEqual({ id, arms: 'slim' })
    expect(parseSkinDraft(q(`draft=${id}`))).toEqual({ id, arms: null })
    expect(parseSkinDraft(q(`draft=${id}&arms=wide`))).toEqual({ id, arms: null })
    expect(draftUrl(id)).toBe(`https://api.millida.net/v2/skins/drafts/${id}.png`)
  })
  test('чужой адрес вместо номера не проходит', () => {
    for (const bad of ['', 'short', '../../../etc/passwd-long', 'https://evil.example/x.png', id + id, id + '/..']) expect(parseSkinDraft(q('draft=' + encodeURIComponent(bad)))).toBeNull()
  })
  test('только PNG 64×64 и не тяжелее 64 КБ', () => {
    expect(draftPngOk(png(64, 64))).toBe(true)
    expect(draftPngOk(png(64, 32))).toBe(false)
    expect(draftPngOk(png(128, 128))).toBe(false)
    expect(draftPngOk(png(64, 64, 70_000))).toBe(false)
    expect(draftPngOk('data:text/html;base64,PGI+')).toBe(false)
    expect(draftPngOk('data:image/png;base64,' + Buffer.from('not a picture at all, really').toString('base64'))).toBe(false)
  })
})
