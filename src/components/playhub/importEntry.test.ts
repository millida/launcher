import { expect, test } from 'bun:test'

const myBuilds = await Bun.file(new URL('./MyBuilds.tsx', import.meta.url)).text()
const importModal = await Bun.file(new URL('../../modals/Import.tsx', import.meta.url)).text()

const barBranch = (): string => {
  const m = myBuilds.match(/if \(bar\) \{([\s\S]*?)\r?\n  \}\r?\n/)
  expect(m, 'ветка `if (bar)` в TakeAllCard пропала — пин смотрит не туда').not.toBeNull()
  return m![1]!
}

test('кнопка импорта в полосе хаба всегда ведёт в окно импорта, а не в перенос', () => {
  const branch = barBranch()
  expect(
    branch,
    'кнопка полосы снова открывает перенос: при найденных Prism/Modrinth App из него нельзя импортировать .mrpack (millida/launcher#42)',
  ).not.toContain("openModal('mvModal')")
  expect(branch, 'кнопка полосы больше не открывает окно импорта').toContain("openModal('impModal')")
})

test('окно импорта само предлагает перенос и импорт файлом', () => {
  expect(importModal, 'из окна импорта пропал переход к переносу сборок Prism/Modrinth App').toContain("openModal('mvModal')")
  expect(importModal, 'из окна импорта пропал импорт файлом .mrpack/.zip').toContain('importPackFile()')
})
