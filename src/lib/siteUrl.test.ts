import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LOCALES } from '../i18n/locales'
import { siteUrl } from './siteUrl'

test('the site opens in the language of the launcher', () => {
  expect(siteUrl('/skins', 'ru')).toBe('https://millida.net/skins')
  expect(siteUrl('/skins', 'en')).toBe('https://millida.net/en/skins')
  expect(siteUrl('/chats?tab=support', 'pt-BR')).toBe('https://millida.net/pt-br/chats?tab=support')
  expect(siteUrl('/hosting', 'uk')).toBe('https://millida.net/uk/hosting')
  for (const { code } of LOCALES) expect(siteUrl('/hosting', code)).toMatch(/^https:\/\/millida\.net(\/[a-z]{2}(-[a-z]{2})?)?\/hosting$/)
})

/** Pages with a price: rubles on the Russian one, dollars on the others. */
const PAID = /openExt\('https:\/\/millida\.net\/(skins|hosting)'\)/g
test('no button opens a hard-coded address of the site: that is the Russian page for everybody', () => {
  const files = readdirSync(join(import.meta.dir, '..'), { recursive: true }) as string[]
  const bad = files.filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && /open(?:Ext|Url)\(\s*['"`]https:\/\/millida\.net/.test(readFileSync(join(import.meta.dir, '..', f), 'utf8').replace(PAID, '')))
  expect(bad).toEqual([])
})
