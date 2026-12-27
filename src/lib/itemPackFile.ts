/**
 * Файл пачки картинок (itemPack.ts, scripts/item-art-pack.mjs): «MIP1», длина шапки (u32 LE), шапка JSON, картинки подряд.
 * Чистая часть: ключи и разбор, без сети и DOM.
 */

/** Our previews lie on two hosts of the CDN and move between them; the name of a file carries the hash of its bytes. */
const PACK_HOME = /^https:\/\/cdn\.millida\.(?:net(?:\/t)?|trade)\/cosmetics\/previews\//
/** Адрес превью без общей части — ключ в пачке; у чужих адресов ключ — адрес целиком. */
export const previewKey = (url: string): string => url.replace(PACK_HOME, '')
/** A preview of ours: only such pictures can be in a pack. */
export const isPackKey = (key: string): boolean => !key.includes('://')

/** The name of a picture across packs: a shot is known by its thing and the preview it was taken with. */
export const pictureId = (kind: 'p' | 'a', key: string, of?: string | null): string => kind + previewKey(key) + (kind === 'a' && of ? ' ' + previewKey(of) : '')

/**
 * Packs taken after the build (scripts/item-art-pack.mjs, DELTA): each holds only what changed, a file never changes once it is
 * out. The index next to them says which picture lies in which file.
 */
export interface FreshIndex {
  v: 1
  packs: { file: string; rows: [key: string, kind: 'p' | 'a', of?: string][] }[]
}
/** Picture → file; a later pack wins. */
export function freshFiles(index: FreshIndex): Map<string, string> {
  const files = new Map<string, string>()
  if (index?.v !== 1 || !Array.isArray(index.packs)) return files
  for (const { file, rows } of index.packs) if (/^[\w-]+\.bin$/.test(file)) for (const [key, kind, of] of rows) files.set(pictureId(kind, key, of), file)
  return files
}

/**
 * [ключ, байт, вид, превью]: «p» — превью каталога, «a» — объёмный снимок; у снимка четвёртым — превью, с которым он снят.
 * Ноль байт — картинка та же, что строкой выше (вещь и её первая расцветка).
 */
export type PackRow = [key: string, size: number, kind: 'p' | 'a', of?: string]
export interface PackHead {
  v: 1
  /** Версия ракурса снимков (itemArtStore.ART_VER): у пачки с другой версией снимки не берутся. */
  art: string
  rows: PackRow[]
}

const MAGIC = 0x3150494d // «MIP1»
const PREFIX = 8

/** Разбор по мере прихода байтов: `push` принимает кусок, целиком пришедшие картинки уходят в `onRow` по порядку файла. */
export function packReader(onHead: (h: PackHead) => void, onRow: (row: PackRow, data: Uint8Array<ArrayBuffer>) => void) {
  let head: PackHead | null = null
  let early = new Uint8Array(0)
  let data = new Uint8Array(0)
  let filled = 0
  let next = 0
  let from = 0
  let end = 0
  const put = (chunk: Uint8Array) => {
    const part = chunk.subarray(0, data.length - filled)
    data.set(part, filled)
    filled += part.length
    while (head && next < head.rows.length && end + head.rows[next]![1] <= filled) {
      const row = head.rows[next++]!
      if (row[1]) from = end
      end += row[1]
      onRow(row, data.subarray(from, end))
    }
  }
  return {
    push(chunk: Uint8Array): void {
      if (head) return put(chunk)
      const joined = new Uint8Array(early.length + chunk.length)
      joined.set(early)
      joined.set(chunk, early.length)
      early = joined
      if (early.length < PREFIX) return
      const view = new DataView(early.buffer)
      if (view.getUint32(0, true) !== MAGIC) throw new Error('item pack: not a pack')
      const size = view.getUint32(4, true)
      if (early.length < PREFIX + size) return
      const parsed = JSON.parse(new TextDecoder().decode(early.subarray(PREFIX, PREFIX + size))) as PackHead
      data = new Uint8Array(parsed.rows.reduce((sum, row) => sum + row[1], 0))
      head = parsed
      onHead(parsed)
      put(early.subarray(PREFIX + size))
      early = new Uint8Array(0)
    },
    /** Все картинки пришли целиком. */
    whole: () => !!head && next === head.rows.length,
  }
}
