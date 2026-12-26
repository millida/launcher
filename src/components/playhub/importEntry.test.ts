import { expect, test } from 'bun:test'
import { freshFound } from '../../state/foundBuilds'
import type { FoundInstance } from '../../ipc/commands'

const read = (p: string) => Bun.file(new URL(p, import.meta.url)).text()
const myBuilds = await read('./MyBuilds.tsx')
const importModal = await read('../../modals/Import.tsx')

const build = (name: string, movable = false): FoundInstance => ({ name, version: '1.21.1', loader: 'fabric', path: '/x/' + name, source: 'Prism', movable })

test('число на плитке — это строки окна: одно и то же, и Prism, и TLauncher, без уже взятых', () => {
  const list = [build('А', true), build('Б'), build('В')]
  expect(freshFound(list, [{ name: 'В' }]).map((x) => x.name)).toEqual(['А', 'Б'])
  expect(freshFound(null, [])).toEqual([])
})

test('плитка и окно берут один список и не ищут сами', () => {
  expect(myBuilds).toContain('useFreshFound()')
  expect(importModal).toContain('freshFound(list, profiles)')
  for (const text of [myBuilds, importModal]) expect(text).not.toContain('scanImports')
})

test('из окна импорта по-прежнему берут файл, а промежуточного окна нет', () => {
  expect(importModal, 'пропал импорт файлом .mrpack/.zip (millida/launcher#42)').toContain('importPackFile()')
  expect(importModal).not.toContain('mvModal')
})
