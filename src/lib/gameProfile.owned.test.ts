import { expect, mock, test } from 'bun:test'

const hue = (name: string) => ({ name, color: '000000' })
let sendCatalog = () => {}
const catalog = new Promise((ok) => (sendCatalog = () => ok({ items: [{ id: 'SANTA_HAT', name: 'Шапка Санты', slot: 'HAT', access: 'PURCHASE', variants: ['green', 'red'].map(hue) }] })))

mock.module('../state/accounts', () => ({ getAccount: () => null, lookOwner: () => '' }))
mock.module('../i18n', () => ({ getLocale: () => 'ru' }))
mock.module('./idbCache', () => ({ idbGet: async () => null, idbSet: async () => {} }))
mock.module('./api', () => ({
  hasMillidaAccount: () => true,
  api: async (path: string) => {
    if (path === '/cosmetics/owned') return { items: ['CROWN', 'SANTA_HAT'], variants: { SANTA_HAT: ['red'] }, since: { 'SANTA_HAT~red': 300, CROWN: 'x' } }
    return path === '/rubies/popularity' ? null : catalog
  },
}))

const { loadCosmeticOwned } = await import('./gameProfile')

test('свои вещи пришли раньше каталога — цвет не теряется', async () => {
  const own = loadCosmeticOwned()
  setTimeout(sendCatalog, 20)
  expect(await own).toMatchObject({ items: ['CROWN', 'SANTA_HAT~red'], since: { 'SANTA_HAT~red': 300 } })
})
