import { describe, expect, test } from 'bun:test'
import { modOffWanted, parseHidden, type ModOffFacts, type Hidden } from './modOff'

const DAY = 24 * 3600_000
const NOW = 1_800_000_000_000
const off: ModOffFacts = { worn: 2, enabled: true, on: false, fits: true, version: '0.3.35' }

describe('«Вещи не видно в игре: мод выключен»', () => {
  const cases: [string, Partial<ModOffFacts>, Hidden | null, boolean][] = [
    ['the build is switched off and the player wears something', {}, null, true],
    ['the mod is switched off for the whole launcher', { enabled: false, on: true }, null, true],
    ['the mod is on: nothing to say', { on: true }, null, false],
    ['nothing is worn: nothing is missing from the game', { worn: 0 }, null, false],
    ['no mod for this game: the button would change nothing', { fits: false }, null, false],
    ['closed yesterday', {}, { at: NOW - DAY, version: '0.3.35' }, false],
    ['closed a week ago', {}, { at: NOW - 7 * DAY, version: '0.3.35' }, true],
    ['closed yesterday, a new version of the mod is out: one more question', {}, { at: NOW - DAY, version: '0.3.34' }, true],
    ['the catalogue is silent: an unknown version is not a new one', { version: '' }, { at: NOW - DAY, version: '0.3.34' }, false],
    ['closed while the catalogue was silent', {}, { at: NOW - DAY, version: '' }, false],
    ['the clock went back: a date from the future does not hide it for years', {}, { at: NOW + 400 * DAY, version: '0.3.35' }, true],
  ]
  for (const [why, facts, hidden, want] of cases) test(why, () => expect(modOffWanted({ ...off, ...facts }, hidden, NOW)).toBe(want))
})

test('a broken record is no record', () => {
  expect(['', 'null', '{', '{"at":"x"}', '[]'].map(parseHidden)).toEqual([null, null, null, null, null])
  expect(parseHidden('{"at":5}')).toEqual({ at: 5, version: '' })
})
