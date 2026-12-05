import type { DailyLadder, DailyStatus, LadderStep, Reward } from '../../lib/rubies'

/**
 * Новогодний календарь v3 (01.12.2026): огонёк — дни декабря подряд, награды стоят на вехах огонька.
 * Всё, что видит игрок, считается из `ladder` ответа службы (ruby-daily.service.ts, режим `calendar`).
 */

/**
 * Календарь огонька, если служба его прислала. Решает только `ladder` с вехами, а не тема сезона:
 * ответ с огоньком и без `theme: 'newyear'` (тестовые часы, другой сезон) иначе уходил в старую сетку
 * из 31 клетки, где между вехами одни «—» (баг 03.12.2026, «половины подарков нет»).
 */
export const ladderOf = (status: Pick<DailyStatus, 'ladder'> | null | undefined): DailyLadder | null =>
  status?.ladder && Array.isArray(status.ladder.steps) && status.ladder.steps.length ? status.ladder : null

/** Цена награды: сумма цен вещей; `estimated` — хоть одна вещь вне продажи и оценена по редкости. */
export function stepValue(list: readonly Reward[]): { value: number; estimated: boolean } {
  let value = 0
  let estimated = false
  for (const r of list) {
    if (r.kind !== 'ITEM' || !r.value) continue
    value += r.value
    estimated ||= !!r.estimated
  }
  return { value, estimated }
}

/** Через сколько дней огонёк дойдёт до `at`: 0 — сегодня (или уже). Не засчитанный ещё сегодняшний вход — это сегодня. */
export const daysTo = (ladder: Pick<DailyLadder, 'fire' | 'litToday'>, at: number): number =>
  Math.max(0, at - ladder.fire - (ladder.litToday ? 0 : 1))

export const finalStep = (ladder: DailyLadder): LadderStep | undefined => ladder.steps.find((s) => s.at === ladder.final)

/** Ближайшая веха, до которой ещё идти и до которой ещё можно дойти. */
export const nextStep = (ladder: DailyLadder): LadderStep | undefined => ladder.steps.find((s) => s.freeState === 'future')

/** Что сгорело: бесплатные вехи, до которых уже не дойти, и (у подписчика) их строка PLUS. */
export function lostRewards(ladder: DailyLadder, own: boolean): { at: number; reward: Reward }[] {
  const out: { at: number; reward: Reward }[] = []
  for (const s of ladder.steps) {
    if (s.freeState === 'missed') for (const reward of s.free) out.push({ at: s.at, reward })
    if (own && s.plusState === 'missed') for (const reward of s.plus) out.push({ at: s.at, reward })
  }
  return out
}

export type Goal = { kind: 'got' } | { kind: 'ready' } | { kind: 'lost' } | { kind: 'ahead'; days: number }

/** Финал глазами игрока: крылья уже твои, ждут, потеряны или до них N дней. */
export function goalOf(ladder: DailyLadder): Goal {
  const fin = finalStep(ladder)
  if (!fin) return { kind: 'lost' }
  if (fin.freeState === 'claimed') return { kind: 'got' }
  if (fin.freeState === 'ready') return { kind: 'ready' }
  if (fin.freeState === 'missed') return { kind: 'lost' }
  return { kind: 'ahead', days: daysTo(ladder, fin.at) }
}

const OUT_KEY = 'm-nyfire-out'

/** Экран «Огонёк погас» — один раз на каждый пропуск. */
export function burnSeen(from: string): boolean {
  try {
    return localStorage.getItem(OUT_KEY) === from
  } catch {
    return false
  }
}

export function markBurnSeen(from: string): void {
  try {
    localStorage.setItem(OUT_KEY, from)
  } catch {}
}
