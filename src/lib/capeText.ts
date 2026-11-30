// Cape names and unlock conditions come from the API in Russian only; the set is closed, so they are translated here.
import type { CapeCatalogItem, MojangCape } from './gameProfile'
import { loadCapeCatalog as capesRaw, loadMojangCapes as mojangRaw } from './gameProfile'
import { i18nReady, t } from '../i18n'

/** Known texts of the cape catalogue: the list is what the translation test holds the tables to. */
export const CAPE_TEXTS = [
  'Основатель', 'Охотник', 'Истребитель', 'Марафонец', 'Легенда', 'Любимец', 'Ветеран', 'Чемпион', 'Путник', 'Страж', 'Титан',
  'Переселенец', 'Сакура', '15 лет',
  'Бета-тестер', 'Тысяча часов', 'Десять тысяч часов', 'Сотня лайков', 'Три года', 'Месяц в топе',
  'Ты был здесь, когда Millida ещё собиралась на коленке.',
  'Десять подтверждённых багов. Плащ заслужен.',
  'Полсотни подтверждённых багов. Отдельный плащ за это.',
  'Тысяча часов. За такое дают плащ.',
  'Правило десяти тысяч часов. Ты его закрыл.',
  'Тебя знают в лицо.',
  'Три года с Millida.',
  'Месяц в топ-10 — это уже не везение.',
  '25-й уровень в Discord Minecraft RU.',
  '50-й уровень в Discord Minecraft RU.',
  '100-й уровень в Discord Minecraft RU.',
  'Запусти OneBlock в Millida Launcher.',
] as const

const NEED = /^Достижение «(.+?)»(?: — ([\s\S]+))?$/

/** "Достижение «X» — how to get it": the dash stays, the catalogue card cuts the condition at it. */
export function capeNeed(text: string | undefined): string | undefined {
  const m = text ? NEED.exec(text) : null
  if (!m) return text ? t(text) : text
  return t('Достижение «{title}»', { title: t(m[1]!) }) + (m[2] ? ' — ' + t(m[2]) : '')
}

const named = <T extends { name: string }>(c: T): T => ({ ...c, name: t(c.name) })

export async function loadCapeCatalog(): Promise<CapeCatalogItem[]> {
  const [list] = await Promise.all([capesRaw(), i18nReady()])
  return Array.isArray(list) ? list.map((c) => ({ ...named(c), requirement: capeNeed(c.requirement) })) : list
}

export async function loadMojangCapes(): Promise<{ items: MojangCape[] }> {
  const [r] = await Promise.all([mojangRaw(), i18nReady()])
  return r && Array.isArray(r.items) ? { ...r, items: r.items.map(named) } : r
}
