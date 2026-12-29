import { expect, test } from 'bun:test'
import { accKindLabel } from './format'

test('the line under a nick names the account and never reads as «not connected»', () => {
  const cases: [string | undefined, string, string][] = [
    ['microsoft', 'Лицензия', 'a licence'],
    ['millida', 'Офлайн-ник', 'nobody plays as the Millida account (owner, 26.12.2026); the bare «Офлайн» made people sign out and in again (25.12.2026)'],
    ['tg', 'Офлайн-ник', 'a Telegram sign-in is the same Millida account'],
    ['offline', 'Офлайн-ник', 'a nick, not a connection status'],
    ['guest', 'Офлайн-ник', 'an old guest row plays by nick too'],
    [undefined, 'Офлайн-ник', 'an unknown row'],
  ]
  for (const [kind, want, why] of cases) expect(accKindLabel(kind), why).toBe(want)
})
