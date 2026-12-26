import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import { PX_NAMES } from './pxArt'
import { volFor } from './px3d/px3d'

// 24.12.2026: «Раскрутить» и «Обновить» просили значки, которых нет в наборе: на месте значка была дыра.
test('каждый значок, который просит код, есть в наборе', async () => {
  const have = new Set(PX_NAMES.map((n) => 'i-' + n))
  const root = new URL('..', import.meta.url).pathname
  const missing: string[] = []
  for await (const f of new Glob('**/*.{ts,tsx}').scan(root)) {
    if (f.includes('.test.')) continue
    const src = await Bun.file(root + f).text()
    const ids = [...src.matchAll(/["'`](i-[a-z][a-z0-9-]*)["'`]/g)].map((m) => m[1]!)
    const px = [...src.matchAll(/<PxIcon[^>]*?\bname="([a-z0-9-]+)"/g)].map((m) => 'i-' + m[1])
    for (const id of [...ids, ...px]) if (!have.has(id) && !volFor(id)) missing.push(id + ' — ' + f)
  }
  expect(missing).toEqual([])
})
