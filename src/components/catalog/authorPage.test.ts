import { describe, expect, test } from 'bun:test'
import { authorPageUrl, isAuthorOnly } from './authorPage'

describe('файл только на странице автора', () => {
  test('узнаём отказ сервера (422) и в строке, и в Error', () => {
    expect(isAuthorOnly('Этот файл автор раздаёт только со своей страницы: modrinth.com')).toBe(true)
    expect(isAuthorOnly(new Error('Этот файл автор раздаёт только со своей страницы: curseforge.com'))).toBe(true)
  })
  test('другие отказы не путаем', () => {
    expect(isAuthorOnly('http 403')).toBe(false)
    expect(isAuthorOnly(null)).toBe(false)
  })
  test('страница автора — из ссылки на источник', () => {
    expect(authorPageUrl({ sourceUrl: 'https://modrinth.com/mod/sodium' })).toBe('https://modrinth.com/mod/sodium')
    expect(authorPageUrl({ sourceUrl: 'https://www.curseforge.com/minecraft/mc-mods/jei', curseforgeId: 238222 })).toBe('https://www.curseforge.com/minecraft/mc-mods/jei')
  })
  test('нет ссылки — проект CurseForge по номеру', () => {
    expect(authorPageUrl({ sourceUrl: null, curseforgeId: 238222 })).toBe('https://www.curseforge.com/projects/238222')
  })
  test('чужой адрес и http не открываем', () => {
    expect(authorPageUrl({ sourceUrl: 'https://evil.example/mod' })).toBeNull()
    expect(authorPageUrl({ sourceUrl: 'http://modrinth.com/mod/x' })).toBeNull()
    expect(authorPageUrl({ sourceUrl: 'https://modrinth.com.evil.example/x' })).toBeNull()
    expect(authorPageUrl(null)).toBeNull()
  })
})
