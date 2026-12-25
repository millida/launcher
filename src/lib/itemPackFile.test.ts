import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { ART_VER } from './itemArtStore'
import { freshFiles, isPackKey, packReader, pictureId, previewKey, type FreshIndex, type PackHead, type PackRow } from './itemPackFile'

const pack = (rows: PackRow[], body: number[]): Uint8Array => {
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, art: ART_VER, rows } satisfies PackHead))
  const out = new Uint8Array(8 + head.length + body.length)
  out.set(new TextEncoder().encode('MIP1'))
  new DataView(out.buffer).setUint32(4, head.length, true)
  out.set(head, 8)
  out.set(body, 8 + head.length)
  return out
}

const read = (file: Uint8Array, chunk: number) => {
  const got: [string, number[]][] = []
  let head: PackHead | null = null
  const r = packReader((h) => (head = h), (row, data) => got.push([row[2] + row[0], [...data]]))
  for (let i = 0; i < file.length; i += chunk) r.push(file.subarray(i, i + chunk))
  return { got, head: head as PackHead | null, whole: r.whole() }
}

describe('пачка картинок магазина', () => {
  const file = pack([['A.png', 3, 'p'], ['A', 2, 'a', 'A.png'], ['A~red', 0, 'a'], ['B.png', 1, 'p']], [1, 2, 3, 4, 5, 6])
  const want: [string, number[]][] = [['pA.png', [1, 2, 3]], ['aA', [4, 5]], ['aA~red', [4, 5]], ['pB.png', [6]]]

  test('одинаково разбирается целиком и по байту', () => {
    for (const chunk of [1, 5, 7, 4096]) expect(read(file, chunk)).toMatchObject({ got: want, whole: true })
  })

  test('оборванный файл отдаёт пришедшее и признаёт обрыв', () => {
    const r = read(file.subarray(0, file.length - 1), 4)
    expect(r.got).toEqual(want.slice(0, 3))
    expect(r.whole).toBe(false)
  })

  test('чужой файл — ошибка, а не пустая пачка', () => {
    expect(() => read(new TextEncoder().encode('<!doctype html>'), 64)).toThrow()
  })

  test('ключ превью — адрес без общей части CDN', () => {
    for (const home of ['https://cdn.millida.net/', 'https://cdn.millida.trade/', 'https://cdn.millida.net/t/']) expect(previewKey(home + 'cosmetics/previews/CAP.1a2b.png')).toBe('CAP.1a2b.png')
    expect(previewKey('https://example.org/x.png')).toBe('https://example.org/x.png')
    expect([isPackKey('CAP.1a2b.png'), isPackKey('https://example.org/x.png')]).toEqual([true, false])
  })

  test('packs on the CDN: a shot belongs to its preview, a later pack wins, a strange file is not asked for', () => {
    const of = (hash: string) => 'https://cdn.millida.trade/cosmetics/previews/WINGS.' + hash + '.png'
    const index: FreshIndex = {
      v: 1,
      packs: [
        { file: 'aa11.bin', rows: [['WINGS', 'a', 'WINGS.1.png'], ['WINGS.1.png', 'p'], ['CAP.1.png', 'p']] },
        { file: '../x.bin', rows: [['HAT.1.png', 'p']] },
        { file: 'bb22.bin', rows: [['WINGS', 'a', 'WINGS.2.png'], ['CAP.1.png', 'p']] },
      ],
    }
    const files = freshFiles(index)
    expect([files.get(pictureId('a', 'WINGS', of('1'))), files.get(pictureId('a', 'WINGS', of('2'))), files.get(pictureId('a', 'WINGS', of('3')))]).toEqual(['aa11.bin', 'bb22.bin', undefined])
    expect([files.get('pCAP.1.png'), files.get('pHAT.1.png')]).toEqual(['bb22.bin', undefined])
    expect(freshFiles({ v: 2 } as unknown as FreshIndex).size).toBe(0)
  })
})

test('пачка в сборке цела и снята нынешним ракурсом', () => {
  const at = new URL('../data/item-art/items.bin', import.meta.url)
  expect(existsSync(at)).toBe(true)
  const r = read(new Uint8Array(readFileSync(at)), 65_536)
  expect(r.whole).toBe(true)
  expect(r.head?.art).toBe(ART_VER)
  expect(r.got.length).toBeGreaterThan(2000)
  // Каждая картинка — WebP.
  expect(r.got.every(([, d]) => String.fromCharCode(...d.slice(0, 4), ...d.slice(8, 12)) === 'RIFFWEBP')).toBe(true)
})
