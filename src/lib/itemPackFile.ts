/**
 * Файл пачки картинок (itemPack.ts, scripts/item-art-pack.mjs): «MIP1», длина шапки (u32 LE), шапка JSON, картинки подряд.
 * Чистая часть: ключи и разбор, без сети и DOM.
 */

/** Адрес превью без этой части — ключ в пачке; у чужих адресов ключ — адрес целиком. */
export const PACK_BASE = 'https://cdn.millida.net/cosmetics/previews/'
export const previewKey = (url: string): string => (url.startsWith(PACK_BASE) ? url.slice(PACK_BASE.length) : url)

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
