import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { interpolate, lookup } from '../i18n/core'
import { EXTRA_LOCALES, type Locale } from '../i18n/locales'

const KEY = 'Выйти из аккаунта {name}'
const table = (code: Locale): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../i18n/locales/${code}.json`, import.meta.url), 'utf8')) as Record<string, string>
const en = table('en')
const shown = (code: Locale) => interpolate(lookup(code, KEY, code === 'ru' ? undefined : table(code), en), { name: 'Millida' })

describe('«Выйти из аккаунта Millida» is one sentence in every language', () => {
  const cases: Array<[Locale, string, string]> = [
    ['ru', 'Выйти из аккаунта Millida', 'Russian keeps the text it always had'],
    ['en', 'Sign out of Millida', 'English reads naturally, not «Sign out of account Millida»'],
    ['tr', 'Millida hesabından çıkış yap', 'Turkish puts the account name before the verb, gluing it after the phrase read wrong'],
    ['ja', 'Millidaアカウントからログアウト', 'Japanese also puts the name first'],
  ]
  for (const [code, want, why] of cases) {
    test(code, () => {
      expect(shown(code), why).toBe(want)
    })
  }

  for (const code of ['en', ...EXTRA_LOCALES] as Locale[]) {
    test(`${code} has the key with the name slot`, () => {
      const text = table(code)[KEY]
      expect(text, `${code}.json lacks the logout line, the player sees English`).toBeString()
      expect(text.split('{name}').length - 1, 'the account name must land exactly once').toBe(1)
    })
  }

  test('the menu renders the whole sentence, nothing is glued after it', () => {
    const menu = readFileSync(new URL('../modals/AccountManager.tsx', import.meta.url), 'utf8')
    expect(menu).toContain("{t('Выйти из аккаунта {name}', { name: 'Millida' })}")
    expect(menu).not.toContain("{t('Выйти из аккаунта')} Millida")
  })
})
