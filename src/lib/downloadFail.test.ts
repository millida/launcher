import { describe, expect, test } from 'bun:test'
import { brokenFile, brokenFileFields, fileNotCame, isFileOf } from './downloadFail'
import { classifyError } from './errorKind'
import { previousFile, type CatalogFile } from '../components/catalog/paid'

const JAR = 'https://garage.millida.net/millida-packs/catalog/packs/borya-online/borya-online-0.22.3-client-404e4e5b38e13a1c.jar'
const BROKEN = JAR + ': файл обрывается на одном месте (70211234, 70254592 из 131558538, ответ 500)'

describe('a file that did not download', () => {
  test('the damaged file is told apart from a bad line, with the numbers the service needs', () => {
    expect(brokenFile(BROKEN)).toEqual({ file: 'borya-online-0.22.3-client-404e4e5b38e13a1c.jar', stops: [70211234, 70254592], size: 131558538, status: 500 })
    expect(brokenFileFields('Error: ' + BROKEN)).toEqual({ file: 'borya-online-0.22.3-client-404e4e5b38e13a1c.jar', stops: '70211234,70254592', tries: 2, size: 131558538, http: 500 })
    expect(classifyError(BROKEN)).toBe('broken_file')
    expect(brokenFileFields(JAR + ': обрыв загрузки (нет связи (reset))'), 'an ordinary cut adds nothing').toEqual({})
  })

  test('only a failed download opens the window, a refusal of the service keeps its own words', () => {
    const table: [string, boolean][] = [
      [BROKEN, true],
      [JAR + ': обрыв загрузки (нет связи (connection reset))', true],
      [JAR + ' → 500 Internal Server Error', true],
      [JAR + ': контрольная сумма не сошлась', true],
      ['https://api.millida.net/v2/catalog/files/tepekv568q76upd11m5kr028/download → 502 Bad Gateway', true],
      ['http 429: Слишком много попыток подряд. Подождите 60 секунд; Retry-After: 60', false],
      ['Этот файл автор раздаёт только со своей страницы: modrinth.com', false],
      ['Сборка не найдена', false],
      ['C:/Games/mods/a.jar: Отказано в доступе. (os error 5)', false],
    ]
    for (const [text, want] of table) expect(fileNotCame(text), text).toBe(want)
  })

  test('the address belongs to the card file, not to its dependency', () => {
    expect(isFileOf(BROKEN, { id: 'tepek', fileName: 'borya-online-0.22.3-client.jar' })).toBe(true)
    expect(isFileOf(BROKEN, { id: 'rx9', fileName: 'borya-online-0.22.2-client.jar' })).toBe(false)
    expect(isFileOf('https://api.millida.net/v2/catalog/files/tepek/download → 502 Bad Gateway', { id: 'tepek', fileName: 'x.jar' })).toBe(true)
  })
})

describe('the version offered instead', () => {
  const file = (id: string, version: string, gameVersions: string[], day: number): CatalogFile => ({ id, version, gameVersions, loaders: ['fabric'], fileName: id + '.jar', size: 1, sha1: null, releasedAt: `2026-12-${day}T00:00:00Z` })
  const files = [file('new', '0.23.0', ['26.4'], 25), file('bad', '0.22.3', ['26.3', '26.4'], 24), file('other', '0.21.16+26.3', ['26.3'], 23), file('prev', '0.22.2', ['26.3', '26.4'], 22)]
  test('is older than the failed one and made for the same build', () => {
    expect(previousFile(files, 'bad', { version: '26.4', loader: 'fabric' }, 'mod')?.id).toBe('prev')
    expect(previousFile(files, 'prev', { version: '26.4', loader: 'fabric' }, 'mod'), 'nothing older').toBeNull()
    expect(previousFile(files, 'bad', { version: '1.20.1', loader: 'fabric' }, 'mod'), 'a file for another game would crash it').toBeNull()
  })
})
