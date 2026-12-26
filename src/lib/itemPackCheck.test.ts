import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import checks from '../../scripts/item-art-check.json'
import { packReader } from './itemPackFile'
import { pictureFaults, type PictureStats } from './pictureCheck'

/**
 * Ни одной чёрной, пустой, обрезанной или слившейся с карточкой картинки в сборке (владелец 23.12.2026). Замер каждой картинки
 * делает сборка пачки и подписывает его хешем её байт: подменённая или незамеренная картинка тест не проходит.
 * Плохая картинка чинится пересборкой пачки (`bun run pack:items`), а не порогом и не списком.
 */
const FIELDS = ['cover', 'size', 'rim', 'mean', 'high', 'black', 'contrast'] as const
const known = checks as unknown as Record<string, [code: string, hash: string, ...stats: number[]]>

test('каждая картинка пачки замерена и видна на своей карточке', () => {
  const bad: string[] = []
  let rows = 0
  const reader = packReader(
    () => undefined,
    ([key, , kind], data) => {
      rows += 1
      const check = known[kind + key]
      if (!check) return void bad.push(`${kind} ${key}: нет замера`)
      const [code, hash, ...stats] = check
      if (createHash('sha1').update(data).digest('hex').slice(0, 12) !== hash) return void bad.push(`${kind} ${code}: картинка не та, что замерена`)
      const faults = pictureFaults(Object.fromEntries(FIELDS.map((f, i) => [f, stats[i]])) as unknown as PictureStats)
      if (faults.length) bad.push(`${kind} ${code}: ${faults.join(', ')}`)
    },
  )
  reader.push(new Uint8Array(readFileSync(new URL('../data/item-art/items.bin', import.meta.url))))
  expect(rows).toBeGreaterThan(2000)
  expect(bad).toEqual([])
})
