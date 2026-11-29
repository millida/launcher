import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MillidaPack } from '../ipc/commands'
import type { PremiumPackDetail } from './premium'

const store = new Map<string, string>()
globalThis.localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { LOCALES, i18nReady, useI18n } = await import('../i18n')
const { packsChanged } = await import('../components/catalog/site')
const { CAPE_TEXTS, capeNeed } = await import('./capeText')
const { langKey } = await import('./langKey')
const { PLAN_TEXTS, localPackDetail, localShowcase } = await import('./premiumLang')

const pack = (p: Partial<MillidaPack>): MillidaPack => ({ slug: 'abonent', title: 'Abonent', summary: '', cover: null, downloads: 0, game: 'native', loader: 'custom', accessRequired: true, hasServer: false, ...p })

const DETAIL = {
  id: 'abonent',
  slug: 'abonent',
  title: 'Абонент',
  tagline: 'Новая хоррор-сборка от Arcania Labs.',
  plans: [
    { id: 'pack', title: 'Только эта сборка', priceKopecks: 1, period: 'month', items: ['Абонент'] },
    { id: 'bundle:arcania-labs', title: 'Все сборки Arcania Labs', priceKopecks: 1, period: 'month', items: ['4 сборок Arcania Labs', 'Новые сборки партнёра — сразу в подписке'] },
  ],
  standardPlan: { id: 'pack:standard', title: 'Стандарт', priceKopecks: 1, period: 'month', items: ['Всё из «Старт»', 'Приоритетная поддержка'] },
} as PremiumPackDetail

const was = useI18n.getState().locale
const use = async (locale: 'ru' | 'en' | 'de') => {
  useI18n.setState({ locale })
  await i18nReady()
}
afterAll(() => useI18n.setState({ locale: was }))

describe('texts the server sends only in Russian', () => {
  beforeAll(() => use('en'))

  test('a paid pack keeps no Russian in an English launcher', () => {
    const got = localPackDetail(DETAIL, [pack({})])
    expect(JSON.stringify(got), 'a Russian title, plan or plan line reached an English player').not.toMatch(/[А-Яа-яЁё]/)
    expect(got.title).toBe('Abonent')
    expect(got.tagline, 'an untranslated line is dropped, the page shows version and loader instead').toBeNull()
    expect(got.plans?.[1]?.items?.[0]).toBe('4 modpacks · Arcania Labs')
  })

  test('the translated catalogue line replaces the Russian one', () => {
    const got = localShowcase({ packs: [DETAIL] }, [pack({ summary: 'A horror modpack.' })])
    expect(got.packs?.[0]?.tagline).toBe('A horror modpack.')
  })

  test('without the catalogue the known title is still translated', () => {
    expect(localPackDetail(DETAIL, []).title).toBe('Abonent')
  })

  test('cape conditions are translated whole and keep the dash the card cuts at', () => {
    const got = capeNeed('Достижение «Три года» — Три года с Millida.')
    expect(got).not.toMatch(/[А-Яа-яЁё]/)
    expect(got?.split(' — ')[0]).toContain('Three years')
  })

  test('a condition nobody knows is shown as sent', () => {
    expect(capeNeed('Что-то новое')).toBe('Что-то новое')
    expect(capeNeed(undefined)).toBeUndefined()
  })

  test('Russian shows the server text untouched', async () => {
    await use('ru')
    expect(localPackDetail(DETAIL, [pack({ title: 'X' })])).toBe(DETAIL)
    expect(capeNeed('Достижение «Путник» — 25-й уровень в Discord Minecraft RU.')).toBe('Достижение «Путник» — 25-й уровень в Discord Minecraft RU.')
    await use('en')
  })
})

describe('every language has these texts', () => {
  for (const { code } of LOCALES.filter((l) => l.code !== 'ru'))
    test(code, () => {
      const table = JSON.parse(readFileSync(join(import.meta.dir, '..', 'i18n', 'locales', code + '.json'), 'utf8')) as Record<string, string>
      expect([...CAPE_TEXTS, ...PLAN_TEXTS].filter((k) => !table[k])).toEqual([])
    })
})

describe('copies of server lists', () => {
  test('each language has its own cache key', () => {
    expect(langKey('site:/skins', 'en')).not.toBe(langKey('site:/skins', 'de'))
  })

  test('the same packs in another language are a change', () => {
    expect(packsChanged([pack({})], [pack({})])).toBe(false)
    expect(packsChanged([pack({})], [pack({ title: 'Абонент' })]), 'a stale Russian title stayed on screen because the slugs matched').toBe(true)
    expect(packsChanged([pack({ summary: 'A' })], [pack({ summary: 'Б' })])).toBe(true)
    expect(packsChanged([], [pack({})])).toBe(true)
  })
})
