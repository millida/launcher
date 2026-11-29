// The paid packs API answers in Russian only. Titles and lines come from the pack catalogue, which is translated;
// plan names and contents are a closed set of texts. Nothing is sent, this only rewrites what was received.
import type { MillidaPack } from '../ipc/commands'
import type { PremiumPack, PremiumPackDetail, PremiumPlan, PremiumShowcase } from './premium'
import { plural } from './format'
import { loadOwnPacksRaw } from './ownPacks'
import { getLocale, i18nReady, t } from '../i18n'

const CYRILLIC = /[А-Яа-яЁё]/

export const PLAN_TEXTS = [
  'Всё из «Старт»',
  'Уникальная косметика',
  'Уникальная роль в Discord',
  'Приоритетная поддержка',
  'Новые сборки партнёра — сразу в подписке',
] as const

function planTitle(title: string): string {
  if (title === 'Только эта сборка') return t('Эта сборка')
  const all = /^Все сборки (.+)$/.exec(title)
  return all ? t('Все сборки') + ' · ' + all[1] : t(title)
}

function planItem(item: string): string {
  const packs = /^(\d+) сбор(?:ка|ки|ок) (.+)$/.exec(item)
  if (!packs) return t(item)
  const n = Number(packs[1])
  return plural(n, t('{n} сборку', { n }), t('{n} сборки', { n }), t('{n} сборок', { n })) + ' · ' + packs[2]
}

const localPlan = (plan: PremiumPlan): PremiumPlan => ({
  ...plan,
  title: plan.title ? planTitle(plan.title) : plan.title,
  items: plan.items?.map(planItem),
})

function localPack<T extends PremiumPack>(pack: T, catalog: MillidaPack[]): T {
  const known = catalog.find((p) => p.slug === (pack.slug || pack.id))
  // A line nobody translated gives way to the version and loader, which read the same in every language.
  const line = known?.summary || (pack.tagline && !CYRILLIC.test(pack.tagline) ? pack.tagline : null)
  return { ...pack, title: known?.title || t(pack.title), tagline: line }
}

export async function withCatalog<T>(ask: Promise<T>, put: (value: T, catalog: MillidaPack[]) => T): Promise<T> {
  const [value, catalog] = await Promise.all([ask, loadOwnPacksRaw().catch(() => [] as MillidaPack[]), i18nReady()])
  return put(value, catalog)
}

export function localShowcase(show: PremiumShowcase, catalog: MillidaPack[]): PremiumShowcase {
  if (getLocale() === 'ru') return show
  return { ...show, plans: show.plans?.map(localPlan), packs: show.packs?.map((p) => localPack(p, catalog)) }
}

export function localPackDetail(detail: PremiumPackDetail, catalog: MillidaPack[]): PremiumPackDetail {
  if (getLocale() === 'ru') return detail
  return {
    ...localPack(detail, catalog),
    plans: detail.plans?.map(localPlan),
    standardPlan: detail.standardPlan ? localPlan(detail.standardPlan) : detail.standardPlan,
  }
}
