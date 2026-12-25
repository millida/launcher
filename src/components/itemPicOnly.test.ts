import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import { readFileSync } from 'node:fs'

/** Картинку вещи ставит ItemPic или useVariantPreview: они берут её из пачки или осветляют. Голый адрес каталога показал бы чёрное пятно. */
test('превью вещи нигде не ставится голым адресом', () => {
  const root = new URL('../', import.meta.url).pathname
  const raw = [...new Glob('**/*.tsx').scanSync(root)].filter((f) => /<img\b[^>]*\bsrc=\{[\w.!?]*\.preview(Url)?!?\}/.test(readFileSync(root + f, 'utf8')))
  expect(raw).toEqual([])
})
