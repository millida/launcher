import { describe, expect, test } from 'bun:test'
import { roomNameProfane } from './roomName'

describe('room name swear filter', () => {
  const cases: Array<[string, boolean, string]> = [
    ['Выживание с друзьями', false, 'an ordinary name passes'],
    ['Мой хлеб лучший', false, 'words are not glued together across spaces'],
    ['BedWars 1.21', false, 'versions and Latin names pass'],
    ['Застрахуй себя', false, 'a word that only contains a root passes'],
    ['Скипидар club', false, 'a safe word with a root inside passes'],
    ['Сука сервер', true, 'plain Russian swearing'],
    ['xyй', true, 'Latin look-alikes'],
    ['6ля', true, 'a digit for a letter'],
    ['х у й', true, 'letters split by spaces'],
    ['с.у.к.а', true, 'letters split by dots'],
    ['blyat room', true, 'transliteration'],
    ['pizdec', true, 'transliteration inside a word'],
    ['fuck this', true, 'English swearing'],
    ['Huyak', true, 'transliterated root at the start of a word'],
  ]
  for (const [name, want, why] of cases) test(why + ': ' + name, () => expect(roomNameProfane(name)).toBe(want))
})
